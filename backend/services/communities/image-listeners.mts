import { registerPostCommitAction, type QueryOptions } from '@data-stores/psql'
import { enqueueOnImageCreated } from '@queues/entity-listeners/enqueues'

/**
 * Runs the image listener for newly placed community images, so an exact copy of a confirmed image
 * alerts staff. With `query` the jobs wait for the caller's commit.
 */
export function enqueueCommunityImageListeners(
  placedImageIds: ReadonlyArray<string | null | undefined>,
  query?: QueryOptions['query'],
): void {
  const imageIds = [...new Set(placedImageIds.filter(id => typeof id === 'string'))]
  if (imageIds.length === 0) return
  const enqueue = async () => {
    await Promise.all(imageIds.map(id => enqueueOnImageCreated(id)))
  }
  if (query) registerPostCommitAction(query, enqueue)
  else void enqueue()
}
