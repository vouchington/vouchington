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

  it('lifts the trust penalty after overlapping revocations of the last two penalties', async () => {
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
      await request1.delete(`/api/v1/report-integrity/penalties/${firstId}`).expect(200)
    } finally {
      restore()
    }
    const persisted = await getTestReportAbusePenaltiesByUserId(reporter!.id)
    expect(persisted.map(row => row.id).toSorted()).toEqual([firstId, secondId].toSorted())
    expect(persisted.filter(row => row.revoked_at === null)).toEqual([])
    expect(await getTestUserBadFaithReporterAt(reporter!.id)).toBeNull()
    expect(await readTestJwtStaleMarker(reporter!.id)).not.toBeNull()
    expect(await readTestJwtStaleMarker(target1!.id)).toBeNull()
    expect(await readTestJwtStaleMarker(target2!.id)).toBeNull()
  })

  it('retains the trust penalty when the previous penalty is revoked during application', async () => {
    const target = await createTestUserDirect({ username: randomUsername() })
    const reporter = await createTestUserDirect({ username: randomUsername() })
    const flag = { reportedUserId: target.id, reporterUserIds: [reporter.id] }
    const firstFlagId = await insertTestReportIntegrityFlag(flag)
    const {
      penalties: [initialPenalty],
    } = await applyReportAbusePenalty(admin.id, firstFlagId)
    const nextFlagId = await insertTestReportIntegrityFlag(flag)
    const restore = afterPostgresTransactionQueryForTest(
      '/* applyReportAbusePenalty_insertPenalties */',
      values => values.includes(nextFlagId),
      async () => {
        await revokeReportAbusePenalty(admin.id, initialPenalty!.id)
      },
    )
    try {
      const applied = await applyReportAbusePenalty(admin.id, nextFlagId)
      expect(applied.penalties).toMatchObject([{ user_id: reporter.id }])
    } finally {
      restore()
    }
    const previous = await getTestReportAbusePenaltiesByFlagId(firstFlagId)
    expect(previous).toMatchObject([{ id: initialPenalty!.id, revoked_at: expect.anything() }])
    expect(await getTestReportAbusePenaltiesByFlagId(nextFlagId)).toMatchObject([
      { user_id: reporter.id, revoked_at: null },
    ])
    const flags = await getTestReportIntegrityFlagsByUserId(target.id)
    expect(flags.find(row => row.id === nextFlagId)?.resolution).toBe('penalized')
    expect(await getTestUserBadFaithReporterAt(reporter.id)).not.toBeNull()
  })
})
