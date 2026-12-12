import { describe, expect, it } from 'vitest'
import {
  createTestUser,
  executeTestAdmittedPost,
  insertContributionAdmissionConsumptionForTest,
} from '@voucha/test-helpers'
import { runContributionAdmission } from './admission.mts'
import { getContributionAdmissionCapacityStatus } from './admission-capacity-status.mts'
import { consumeVoteRelationQuota, getVoteRelationQuota } from './vote-relation-admission.mts'

describe('vote and relation admission', () => {
  it('keeps vote and relation usage separate from post admission in both directions', async () => {
    const { id } = await createTestUser()
    await consumeVoteRelationQuota(id, false, null)
    const window = {
      short: { limit: 1, windowSeconds: 60 },
      daily: { limit: 1, windowSeconds: 86_400 },
    }
    const policy = { global: window, type: window }
    await expect(getContributionAdmissionCapacityStatus(id, 'discussion', policy)).resolves.toEqual(
      {
        allowed: true,
      },
    )
    await runContributionAdmission({
      actorId: id,
      idempotencyKey: crypto.randomUUID(),
      intent: { request: crypto.randomUUID() },
      source: 'discussion',
      policy,
      execute: executeTestAdmittedPost,
    })
    await expect(getVoteRelationQuota(id, false, null)).resolves.toEqual({ used: 1, limit: 10 })
  })

  it('ignores expired charges and retries when the oldest active charge expires', async () => {
    const { id } = await createTestUser()
    const now = Date.now()
    for (const hoursAgo of [26, 25, 23, 8, 7, 6, 5, 4, 3, 2, 1]) {
      await insertContributionAdmissionConsumptionForTest({
        actorId: id,
        source: 'vote_or_relation',
        committedAt: new Date(now - hoursAgo * 3_600_000),
      })
    }

    await expect(getVoteRelationQuota(id, false, null)).resolves.toEqual({ used: 9, limit: 10 })
    await expect(consumeVoteRelationQuota(id, false, null)).resolves.toBeUndefined()
    // The 23-hour-old charge expires in one hour. Allow a few seconds for fixture writes.
    await expect(consumeVoteRelationQuota(id, false, null)).rejects.toMatchObject({
      retryAfterSeconds: expect.closeTo(3600, -1),
    })
  })

  it('retains usage across plan changes and bypasses charges for administrators', async () => {
    const { id } = await createTestUser()
    await consumeVoteRelationQuota(id, false, 'plus')
    await consumeVoteRelationQuota(id, true, null)
    await expect(getVoteRelationQuota(id, true, null)).resolves.toEqual({ used: 1, limit: -1 })
    await expect(getVoteRelationQuota(id, false, 'plus')).resolves.toEqual({ used: 1, limit: 50 })
    await expect(getVoteRelationQuota(id, false, 'pro')).resolves.toEqual({ used: 1, limit: 100 })
  })
})
