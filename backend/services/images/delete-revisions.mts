import type { TransactionQuery } from '@data-stores/psql'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInputs } from '@services/posts/moderation-input'

/** One deletion page. History includes retired attachments, moderation only live placements. */
export async function prepareImageDeletionPostRevisions(
  transaction: TransactionQuery,
  postIds: readonly string[],
  deletedImageId: string,
) {
  const inputs = await getPostModerationInputs(postIds, { query: transaction })
  return inputs.map(({ post, attachments }) => {
    const before = attachments.map(image => image.image_id)
    return {
      postId: post.id,
      hash: createPostModerationContent(post).content_sha256,
      changes: { post_images: { before, after: before.filter(id => id !== deletedImageId) } },
    }
  })
}
