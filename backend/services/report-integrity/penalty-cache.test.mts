import { describe, expect, it } from 'vitest'
import { caches } from '@services/entity-cache/caches'
import { getPrivateUserByAny } from '@services/users/get'
import { createTestUser, insertTestReportIntegrityFlag } from '@voucha/test-helpers'
import { applyReportAbusePenalty } from './apply-penalty.mts'
import { revokeReportAbusePenalty } from './revoke-penalty.mts'

describe('report penalty cache invalidation', () => {
  it('refreshes cached private identity after applying and revoking a penalty', async () => {
    const getCached = caches.users_private.cacheGetByAny(getPrivateUserByAny)
    const admin = await createTestUser({ administrator: true })
    const reporter = await createTestUser()
    const flagId = await insertTestReportIntegrityFlag({
      reportedUserId: reporter.id,
      reporterUserIds: [reporter.id],
    })
    await expect(getCached(reporter.id)).resolves.toMatchObject({ bad_faith_reporter_at: null })
    const { penalties } = await applyReportAbusePenalty(admin.id, flagId)
    await expect(getCached(reporter.id)).resolves.toMatchObject({
      bad_faith_reporter_at: expect.anything(),
    })
    await revokeReportAbusePenalty(admin.id, penalties[0]!.id)
    await expect(getCached(reporter.id)).resolves.toMatchObject({ bad_faith_reporter_at: null })
  })
})
