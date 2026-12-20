import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { RECONCILE_COMMUNITY_BAN_JOB } from '@queues/background/enqueues/community-ban-reconciliation-jobs'
import { communityBanHandlers } from '@workers/community-ban-reconciliation/workers'
import { startBackgroundHarness } from '@voucha/test-helpers/real-glide-background'
import { createBackgroundProcessor } from '../processors.mts'
import { getCommunityMember } from '@services/communities/members/get'
import { joinCommunity } from '@services/communities/members/join'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityBan,
  listTestCommunityBanReconciliationIds,
} from '@voucha/test-helpers'
import { describe, it, expect } from 'vitest'
describe('community ban reconciliation worker', () => {
  it('consumes a targeted reconciliation job and removes the regular membership', async () => {
    const [owner, member] = await Promise.all([createTestUser(), createTestUser()])
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'public' })
    await joinCommunity(member.id, community)
    await insertTestCommunityBan({
      communityId: community.id,
      userId: member.id,
      bannedById: owner.id,
    })
    const [id] = await listTestCommunityBanReconciliationIds(community.id, member.id)
    expect(id).toBeDefined()
    const harness = await startBackgroundHarness({
      connection: { connection: workerQueueConnection, prefix: workerQueuePrefix },
      createProcessor: createBackgroundProcessor,
      bodies: Object.fromEntries(
        communityBanHandlers.map(handler => [handler.job.name, handler.handle]),
      ),
    })
    expect(RECONCILE_COMMUNITY_BAN_JOB.options.ordering).toEqual({
      key: 'community-ban-reconciliation',
      concurrency: 1,
    })
    const job = await harness.add(RECONCILE_COMMUNITY_BAN_JOB, { id: id! })
    await expect(harness.settled(job)).resolves.toBe('completed')
    expect(await getCommunityMember(community.id, member.id)).toBeNull()
    expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toEqual([])
  })
})
