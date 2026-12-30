import { registerPostCommitAction, type QueryOptions } from '@data-stores/psql'
import { enqueueOnImageCreated } from '@queues/entity-listeners/enqueues'

/**
 * Runs the image listener for a newly placed community image, so an exact copy of a confirmed
 * image alerts staff. With `query` the job waits for the caller's commit.
 */
export function enqueueCommunityImageListener(
  imageId: string | null | undefined,
  query?: QueryOptions['query'],
): void {
  if (!imageId) return
  if (query) {
    registerPostCommitAction(query, async () => {
      await enqueueOnImageCreated(imageId)
    })
  } else {
    void enqueueOnImageCreated(imageId)
  }
}
