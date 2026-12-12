import { describe, expect, it } from 'vitest'
import { createTestUser, executeTestAdmittedPost } from '@voucha/test-helpers'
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

  it('retains usage across plan changes and bypasses charges for administrators', async () => {
    const { id } = await createTestUser()
    await consumeVoteRelationQuota(id, false, 'plus')
    await consumeVoteRelationQuota(id, true, null)
    await expect(getVoteRelationQuota(id, true, null)).resolves.toEqual({ used: 1, limit: -1 })
    await expect(getVoteRelationQuota(id, false, 'plus')).resolves.toEqual({ used: 1, limit: 50 })
    await expect(getVoteRelationQuota(id, false, 'pro')).resolves.toEqual({ used: 1, limit: 100 })
  })
})
