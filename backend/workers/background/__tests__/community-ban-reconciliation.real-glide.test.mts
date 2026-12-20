import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import {
  COMMUNITY_BAN_SWEEP_JOB,
  RECONCILE_COMMUNITY_BAN_JOB,
} from '@queues/background/enqueues/community-ban-reconciliation-jobs'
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
import * as reconciliation from '@services/communities/bans/reconcile-membership'
import { describe, it, expect, vi } from 'vitest'

function startHarness() {
  return startBackgroundHarness({
    connection: { connection: workerQueueConnection, prefix: workerQueuePrefix },
    createProcessor: createBackgroundProcessor,
    bodies: Object.fromEntries(
      communityBanHandlers.map(handler => [handler.job.name, handler.handle]),
    ),
  })
}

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
    const harness = await startHarness()
    expect(RECONCILE_COMMUNITY_BAN_JOB.options.ordering).toEqual({
      key: 'community-ban-reconciliation',
      concurrency: 1,
    })
    const job = await harness.add(RECONCILE_COMMUNITY_BAN_JOB, { id: id! })
    await expect(harness.settled(job)).resolves.toBe('completed')
    expect(await getCommunityMember(community.id, member.id)).toBeNull()
    expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toEqual([])
  })

  it('retains the same sweep for a second delivery until the outbox is empty', async () => {
    using processEvent = vi
      .spyOn(reconciliation, 'processCommunityBanReconciliation')
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false)
    const harness = await startHarness()
    const job = await harness.add(COMMUNITY_BAN_SWEEP_JOB, {})
    await expect(harness.settled(job)).resolves.toBe('completed')
    await harness.activated(job, 2)
    expect(processEvent.mock.calls).toEqual([[], []])
  })
})
