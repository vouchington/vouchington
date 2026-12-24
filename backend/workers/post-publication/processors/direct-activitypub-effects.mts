import { enqueueBulkSyncPosts } from '@queues/activitypub/enqueues/publishing'
import { listPostsToSync } from '@services/activitypub-delivery'

/** Checks the few affected posts that other servers hold, or should be sent. */
export async function enqueueActivityPubPostSyncs(
  postIds: readonly string[],
  changeId: string,
): Promise<void> {
  const federated = await listPostsToSync(postIds)
  if (federated.length > 0)
    await enqueueBulkSyncPosts(federated.map(postId => ({ postId, changeId })))
}
