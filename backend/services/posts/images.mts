import { validatePostImageInputs } from './image-input-validation.mts'
import { isForeignKeyViolation } from '@vouchington/postgres'
import { beginTransaction } from '@data-stores/psql'
import type { PrivateUser } from '@services/users/types'
import type { Post } from './types.mts'
import { createPostModerationContent } from './content.mts'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import { createPostRevision } from '@services/post-revisions'
import { recordPostPublicationChange } from '@services/post-publication'
import { resetPostImageClearance } from './image-publication-state.mts'
import {
  assertPostImagePlacementCapacity,
  syncPostImagePlacements,
  type PostImagePlacement,
} from './image-placements.mts'
import { repairFailedImageDeliveryMutation } from '@services/media-delivery-safety'
import onError from '@modules/on-error'
import { assertPostImagesCanBeUpdated } from './images-update-authorization.mts'
import { completePostImageUpdate } from './complete-post-image-update.mts'
import { findResentPostImages, readPlacedPostImages } from './saved-post-images.mts'
import { runSequentially } from '@modules/utils/run-sequentially'
import {
  prepareLockedPostImageUpdate,
  lockPostImageAdmission,
} from './prepare-locked-image-update.mts'
import type { PostImageInput } from './images-types.mts'
export type { PostImageInput } from './images-types.mts'

export { getPostImages } from './post-image-read.mts'
type PostImage = PostImagePlacement
export async function setPostImages(
  currentUser: PrivateUser,
  post: Post,
  requestedImages: PostImageInput[],
  expectedImages: PostImageInput[],
): Promise<PostImage[]> {
  const images = requestedImages.map(image => ({
    ...image,
    image_id: image.image_id.toLowerCase(),
  }))
  await assertPostImagesCanBeUpdated(currentUser, post, images)
  const imageIds = images.map(image => image.image_id)
  let deliveryPrepared = false
  async function savePostImagesInTransaction() {
    await using query = await beginTransaction()
    async function saveImageRows() {
      const { postState, previousImages } = await prepareLockedPostImageUpdate(
        query,
        post.id,
        expectedImages,
      )
      await runSequentially([
        () =>
          validatePostImageInputs(
            images,
            currentUser.id,
            currentUser.roles.includes('administrator'),
            query,
          ),
        () => lockPostImageAdmission(query, imageIds),
        () => assertPostImagePlacementCapacity(post.id, imageIds, query),
      ])
      deliveryPrepared = true
      const {
        title,
        markdown,
        bonus_requirements,
        outcome_text,
        ai_summary_markdown,
        llm_moderation_content_sha256,
        clearance_version,
        approved_at,
        rejected_at,
        in_review_at,
        clearance_changed_by_id,
        clearance_public_reason_code,
        clearance_private_note,
        clearance_platform_override,
      } = postState
      const { content_sha256: moderationSha } = createPostModerationContent({
        title,
        markdown,
        images,
        structured_data: { bonus_requirements, outcome_text },
        ai_summary_markdown: ai_summary_markdown ?? undefined,
      })
      const resentImages = await findResentPostImages(query, {
        postId: post.id,
        approvedAt: approved_at,
        savedImages: previousImages,
        requestedImages: images,
        savedContentSha: llm_moderation_content_sha256,
        requestedContentSha: moderationSha,
      })
      if (resentImages) return { savedImages: resentImages, rollback: null }

      await query(
        sql`/* setPostImages:deleteImages */ DELETE FROM post_images WHERE post_id = ${post.id}`,
      )

      if (images.length > 0) {
        await query(sql`/* setPostImages:insertImages */
        INSERT INTO post_images (post_id, image_id, order_index, caption)
        SELECT ${post.id}, image_id, order_index, caption
        FROM UNNEST(
          ${imageIds}::uuid[],
          ${images.map(img => img.order_index)}::int[],
          ${images.map(img => img.caption?.trim() ?? '')}::text[]
        ) AS t(image_id, order_index, caption)
      `)
      }
      let currentClearanceVersion: string | null = null
      let rows: PostImage[] = []
      let revisionId = ''
      await runSequentially([
        () => syncPostImagePlacements(post.id, imageIds, query, { capacityChecked: true }),
        () =>
          query(sql`/* setPostImages:moderationContentSha */
      UPDATE posts
      SET llm_moderation_content_sha256 = ${moderationSha}
      WHERE id = ${post.id}
        `),
        async () => {
          currentClearanceVersion = await resetPostImageClearance(query, post.id, currentUser.id)
        },
        async () => {
          rows = await readPlacedPostImages(query, post.id)
        },
        async () => {
          const revision = await createPostRevision(
            post.id,
            'update',
            {
              post_images: {
                before: previousImages.map(image => image.image_id),
                after: rows.map(image => image.image_id),
              },
            },
            currentUser.id,
            { query },
          )
          revisionId = revision.id
        },
      ])
      await recordPostPublicationChange(query, {
        scope: { type: 'post', postId: post.id },
        reason: 'post_content_reset',
      })
      return {
        savedImages: rows,
        rollback: {
          revisionId,
          currentImages: rows,
          images: previousImages,
          currentLlmModerationContentSha256: moderationSha,
          llmModerationContentSha256: llm_moderation_content_sha256,
          currentClearanceVersion,
          clearanceVersion: clearance_version,
          approvedAt: approved_at,
          rejectedAt: rejected_at,
          inReviewAt: in_review_at,
          clearanceChangedById: clearance_changed_by_id,
          clearancePublicReasonCode: clearance_public_reason_code,
          clearancePrivateNote: clearance_private_note,
          clearancePlatformOverride: clearance_platform_override,
        },
      }
    }
    const result = await saveImageRows()
    await query.commit()
    return result
  }
  const { savedImages, rollback } = await savePostImagesInTransaction().catch(
    async (err: unknown) => {
      if (deliveryPrepared) {
        await repairFailedImageDeliveryMutation({
          postIds: [post.id],
          imageIds,
        }).catch(onError)
      }
      if (isForeignKeyViolation(err)) {
        /* v8 ignore next -- defensive race fallback; validation covers normal incomplete/missing images */
        throw createHttpError(400, 'Image not found or not complete')
      }
      throw err
    },
  )
  await completePostImageUpdate({
    postId: post.id,
    imageIds,
    rollback,
  })
  return savedImages
}
