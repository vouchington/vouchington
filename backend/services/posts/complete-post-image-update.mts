import { enqueueOnPostUpdated } from '@queues/entity-listeners/enqueues'
import { invalidate } from '@services/entity-cache/invalidate'
import { enqueueSyncMediaDeliveryRegistryImages } from '@queues/notifications/enqueues'
import { repairFailedImageDeliveryMutation } from '@services/media-delivery-safety'
import { rollbackPostImages, type PostImageRollback } from './images-rollback.mts'

export async function completePostImageUpdate(input: {
  postId: string
  imageIds: string[]
  /** Null when an approved post's saved images were sent again, which wrote nothing to undo. */
  rollback: PostImageRollback | null
}): Promise<void> {
  const { postId, imageIds, rollback } = input
  // Repair existing exact-route denial markers against committed authority. Newly created
  // placement records publish through the outbox worker; enqueue below accelerates that work.
  const changedImageIds = [
    ...new Set([...imageIds, ...(rollback?.images ?? []).map(image => image.image_id)]),
  ]
  await repairFailedImageDeliveryMutation({ postIds: [postId], imageIds: changedImageIds })
  void enqueueSyncMediaDeliveryRegistryImages(changedImageIds)
  // A changed image set had its clearance reset committed with the write; no listener resets it.
  await invalidate.posts(postId)
  try {
    await enqueueOnPostUpdated(postId, { contentChanged: true })
  } catch (err) {
    if (rollback) await rollbackPostImages(postId, rollback)
    throw err
  }
}
