import { readTestJwtStaleMarker } from '@voucha/test-helpers/jwt-stale-markers'
import { afterPostgresTransactionQueryForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { describe, it, expect, beforeAll } from 'vitest'
import { randomBytes } from 'node:crypto'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  createTestUserDirect,
  getTestReportAbusePenaltiesByFlagId,
  getTestReportAbusePenaltiesByUserId,
  getTestReportIntegrityFlagsByUserId,
  getTestUserBadFaithReporterAt,
  insertTestReportIntegrityFlag,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { applyReportAbusePenalty } from '@services/report-integrity/apply-penalty'
import { revokeReportAbusePenalty } from '@services/report-integrity/revoke-penalty'
import { clearJwtStaleIfCurrent } from '@data-stores/valkey/jwt-stale'

describe('report-integrity penalty concurrency', () => {
  const randomUsername = () => `test-ri-race-${randomBytes(4).toString('hex')}`
  let admin: PrivateUser

  beforeAll(async () => {
    admin = await createTestUser({ administrator: true, username: randomUsername() })
  })

  it('rejects overlapping revocations of the last two active penalties with a 409', async () => {
    const [target1, target2, reporter] = await Promise.all([
      createTestUserDirect({ username: randomUsername() }),
      createTestUserDirect({ username: randomUsername() }),
      createTestUserDirect({ username: randomUsername() }),
    ])
    const [flag1, flag2] = await Promise.all([
      insertTestReportIntegrityFlag({
        reportedUserId: target1!.id,
        reporterUserIds: [reporter!.id],
      }),
      insertTestReportIntegrityFlag({
        reportedUserId: target2!.id,
        reporterUserIds: [reporter!.id],
      }),
    ])
    const { penalties: penalties1 } = await applyReportAbusePenalty(admin.id, flag1)
    const { penalties: penalties2 } = await applyReportAbusePenalty(admin.id, flag2)
    const marker = await readTestJwtStaleMarker(reporter!.id)
    expect(marker).not.toBeNull()
    await expect(clearJwtStaleIfCurrent(reporter!.id, marker!)).resolves.toBe(true)
    const [request1, request2] = [createRequest(), createRequest()]
    await Promise.all([request1.authenticateAs(admin), request2.authenticateAs(admin)])
    const firstId = penalties1[0]!.id
    const secondId = penalties2[0]!.id
    const restore = afterPostgresTransactionQueryForTest(
      '/* revokeReportAbusePenalty */',
      values => values.includes(firstId),
      async () => {
        await request2.delete(`/api/v1/report-integrity/penalties/${secondId}`).expect(200)
      },
    )
    try {
      await request1.delete(`/api/v1/report-integrity/penalties/${firstId}`).expect(409)
    } finally {
      restore()
    }
    const persisted = await getTestReportAbusePenaltiesByUserId(reporter!.id)
    expect(
      persisted.filter(penalty => penalty.revoked_at === null).map(penalty => penalty.id),
    ).toEqual([firstId])
    expect(await getTestUserBadFaithReporterAt(reporter!.id)).not.toBeNull()
    expect(await readTestJwtStaleMarker(reporter!.id)).toBeNull()

    await request1.delete(`/api/v1/report-integrity/penalties/${firstId}`).expect(200)
    expect(await getTestUserBadFaithReporterAt(reporter!.id)).toBeNull()
    expect(await readTestJwtStaleMarker(reporter!.id)).not.toBeNull()
    expect(await readTestJwtStaleMarker(target1!.id)).toBeNull()
    expect(await readTestJwtStaleMarker(target2!.id)).toBeNull()
  })

  it('rejects an application that would leave an active penalty without a trust stamp', async () => {
    const target = await createTestUserDirect({ username: randomUsername() })
    const reporter = await createTestUserDirect({ username: randomUsername() })
    const flag = { reportedUserId: target.id, reporterUserIds: [reporter.id] }
    const firstFlagId = await insertTestReportIntegrityFlag(flag)
    const {
      penalties: [initialPenalty],
    } = await applyReportAbusePenalty(admin.id, firstFlagId)
    const nextFlagId = await insertTestReportIntegrityFlag(flag)
    const restore = afterPostgresTransactionQueryForTest(
      '/* applyReportAbusePenalty_stampUsers */',
      values => values.some(value => Array.isArray(value) && value.includes(reporter.id)),
      async () => {
        await revokeReportAbusePenalty(admin.id, initialPenalty!.id)
      },
    )
    try {
      await expect(applyReportAbusePenalty(admin.id, nextFlagId)).rejects.toMatchObject({
        status: 409,
        cause: { code: '40001' },
      })
    } finally {
      restore()
    }
    expect(await getTestReportAbusePenaltiesByFlagId(nextFlagId)).toEqual([])
    const flags = await getTestReportIntegrityFlagsByUserId(target.id)
    expect(flags.find(row => row.id === nextFlagId)?.resolved_at).toBeNull()
    expect(await getTestUserBadFaithReporterAt(reporter.id)).toBeNull()
  })
})
