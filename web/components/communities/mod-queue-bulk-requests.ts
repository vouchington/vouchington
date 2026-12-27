import { rejectPost, unpublishCommunityPost } from '@/lib/api/client'
import { deletePost } from '@/lib/api/client/post-mutations'

/** A bulk action's requests, sent once per target however many selected entries name it. */
export function createModQueueBulkRequests({
  communitySlug,
  isStaff,
  onRejectionError,
  text,
}: {
  communitySlug: string
  isStaff: boolean
  onRejectionError: (err: unknown) => void
  text: string
}) {
  const rejectPromises = new Map<string, Promise<void>>()
  const unpublishPromises = new Map<string, Promise<void>>()
  const deletePromises = new Map<string, Promise<void>>()

  const once = (
    promises: Map<string, Promise<void>>,
    id: string,
    send: () => Promise<void>,
  ): Promise<void> => {
    const existing = promises.get(id)
    if (existing) return existing
    const promise = send()
    promises.set(id, promise)
    return promise
  }

  return {
    rejectPostOnce: (postId: string, reviewVersion: string | undefined) =>
      once(rejectPromises, postId, () =>
        rejectPost(communitySlug, postId, { isStaff, text, reviewVersion }).catch(
          (err: unknown) => {
            onRejectionError(err)
            throw err
          },
        ),
      ),
    unpublishPostOnce: (postId: string) =>
      once(unpublishPromises, postId, () =>
        unpublishCommunityPost(communitySlug, postId, { isStaff, text }),
      ),
    deleteCommentOnce: (commentId: string) =>
      once(deletePromises, commentId, async () => {
        await deletePost(commentId)
      }),
  }
}
