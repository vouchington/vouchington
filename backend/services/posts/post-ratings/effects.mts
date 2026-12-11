import { enqueueOnPostUpdated } from '@queues/entity-listeners/enqueues'
import { enqueueBulkEvaluateRssFeedDiscoverability } from '@queues/rss-feed-maintenance/enqueues/discoverability'
import { searchRssFeedIdsByTopicIds } from '@services/rss-feeds/search-by-topic-ids'
import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import onError from '@modules/on-error'

export async function settlePostRatingEffects(postId: string, topicIds: string[]): Promise<void> {
  const entityAdmission = awaitReportedEnqueueAdmission(() => enqueueOnPostUpdated(postId))
  try {
    const rssFeedIds = await searchRssFeedIdsByTopicIds(topicIds)
    await awaitReportedEnqueueAdmission(() => enqueueBulkEvaluateRssFeedDiscoverability(rssFeedIds))
  } catch (err) {
    onError(new Error('Post-rating RSS discoverability preparation failed', { cause: err }))
  }
  await entityAdmission
}
