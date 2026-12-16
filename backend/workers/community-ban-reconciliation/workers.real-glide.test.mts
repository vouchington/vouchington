import { closeAndUnregisterGlideMQInstance } from '@data-stores/valkey-glide-mq'
import { enqueueCommunityBanReconciliation } from '@queues/community-ban-reconciliation/enqueues'
import { communityBanReconciliationQueue } from '@queues/community-ban-reconciliation/queues'
import { getCommunityMember } from '@services/communities/members/get'
import { joinCommunity } from '@services/communities/members/join'
import {
  createTestUser,
  getEnqueuedJobId,
  insertTestCommunity,
  insertTestCommunityBan,
  listTestCommunityBanReconciliationIds,
} from '@voucha/test-helpers'
import { describe, it, expect, onTestFinished } from 'vitest'
import { waitForRealGlideEvent } from '../../test-helpers/real-glide-terminal-deadline.mts'
import { createCommunityBanReconciliationWorker } from './workers.mts'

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
    const worker = await createCommunityBanReconciliationWorker()
    onTestFinished(async () => {
      await worker.close(true)
      await closeAndUnregisterGlideMQInstance(worker)
    })
    const finished = Promise.withResolvers<string>()
    worker.on('completed', job => {
      if (job.data.id === id) finished.resolve(job.id)
    })
    worker.on('failed', (job, error) => {
      if (job?.data.id === id) finished.reject(error)
    })
    await waitForRealGlideEvent(
      worker.waitUntilReady(),
      'community ban reconciliation worker startup',
    )
    const jobId = getEnqueuedJobId(await enqueueCommunityBanReconciliation({ id: id! }))
    onTestFinished(async () => {
      await (await communityBanReconciliationQueue.getJob(jobId))?.remove()
    })

    await expect(
      waitForRealGlideEvent(finished.promise, 'membership reconciliation'),
    ).resolves.toBe(jobId)
    expect(await getCommunityMember(community.id, member.id)).toBeNull()
    expect(await listTestCommunityBanReconciliationIds(community.id, member.id)).toEqual([])
  })
})
