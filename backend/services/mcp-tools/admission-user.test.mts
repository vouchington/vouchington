import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  insertTestReportAbusePenalty,
  getTestUserBadFaithReporterAt,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers'
import { getMcpAdmissionUser } from './admission-user.mts'

describe('getMcpAdmissionUser', () => {
  it('uses the oldest active penalty for both admission and private user trust', async () => {
    const user = await createTestUser()
    const admin = await createTestUser()
    const penalty = { userId: user.id, createdById: admin.id }
    const now = Date.now()
    await insertTestReportAbusePenalty({
      ...penalty,
      createdAt: new Date(now - 3000),
      revokedAt: new Date(now - 2500),
      revokedById: admin.id,
    })
    expect((await getMcpAdmissionUser(user.id))?.bad_faith_reporter_at).toBeNull()
    expect(await getTestUserBadFaithReporterAt(user.id)).toBeNull()

    const oldest = new Date(now - 2000)
    await insertTestReportAbusePenalty({ ...penalty, createdAt: new Date(now - 1000) })
    await insertTestReportAbusePenalty({ ...penalty, createdAt: oldest })
    expect((await getMcpAdmissionUser(user.id))?.bad_faith_reporter_at).toEqual(oldest)
    expect(await getTestUserBadFaithReporterAt(user.id)).toEqual(oldest)
  })

  it('uses active suspension presence across multiple records and their lift', async () => {
    const user = await createTestUser()
    expect((await getMcpAdmissionUser(user.id))?.is_suspended).toBe(false)

    await suspendTestUser(user.id, 'first')
    await suspendTestUser(user.id, 'second')
    expect((await getMcpAdmissionUser(user.id))?.is_suspended).toBe(true)

    await unsuspendTestUser(user.id)
    expect((await getMcpAdmissionUser(user.id))?.is_suspended).toBe(false)
  })
})
