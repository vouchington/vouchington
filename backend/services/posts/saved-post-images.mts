import { getMediaDeliveryEdgeEnforcementMode } from '@modules/aws/media-delivery-registry'
import { readablePostImages } from './post-image-read.mts'
import { POST_IMAGES_CHANGED } from '@modules/on-error/error-codes'
import { createCodedError } from '@vouchington/sentry'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import type { PostImagePlacement } from './image-placements.mts'
import { postImagesEqual } from './images-rollback-state.mts'
import type { PostImageInput } from './images-types.mts'

export async function readPlacedPostImages(
  query: TransactionQuery,
  postId: string,
): Promise<PostImagePlacement[]> {
  const { rows } = await query<PostImagePlacement>(sql`/* setPostImages:savedImages */
    SELECT post_image.image_id, post_image.order_index, post_image.caption,
      placement.id AS placement_id, placement.revision AS placement_revision
    FROM post_images post_image
    JOIN image_placements image_placement
      ON image_placement.post_id = post_image.post_id
      AND image_placement.image_id = post_image.image_id
    JOIN media_placements placement ON placement.id = image_placement.placement_id
    WHERE post_image.post_id = ${postId}
      AND placement.retired_at IS NULL
    ORDER BY post_image.order_index
  `)
  return rows
}

/**
 * The saved images, when an approved post is sent exactly that set again: then there is nothing new
 * to decide and the approval stands. Null for a post that is not approved, any difference in images,
 * order or captions, a stored digest that is not for this content, or a saved image that is no
 * longer placed, so the caller writes the set and resets clearance.
 *
 * A post that is not approved must take the write: an earlier replacement whose job enqueue fails
 * rolls itself back unless a later write moved the clearance version, which would undo this resend.
 */
export async function findResentPostImages(
  query: TransactionQuery,
  input: {
    postId: string
    approvedAt: Date | null
    savedImages: Parameters<typeof postImagesEqual>[0]
    requestedImages: PostImageInput[]
    savedContentSha: Buffer
    requestedContentSha: Buffer
  },
): Promise<PostImagePlacement[] | null> {
  const requested = input.requestedImages
    .toSorted((a, b) => a.order_index - b.order_index)
    .map(image => ({
      image_id: image.image_id,
      order_index: image.order_index,
      caption: image.caption?.trim() ?? '',
    }))
  if (!input.approvedAt || !postImagesEqual(input.savedImages, requested)) return null
  if (!input.savedContentSha.equals(input.requestedContentSha)) return null
  const placed = await readPlacedPostImages(query, input.postId)
  return placed.length === input.savedImages.length ? placed : null
}

// Compare under the post lock, before replacing rows or reactivating placements.
export async function readExpectedPostImages(
  query: TransactionQuery,
  postId: string,
  expected: PostImageInput[],
) {
  // Retain every stored row for rollback. The editor sees the public projection,
  // while the images endpoint can also return eligible rows before edge delivery.
  const statement = sql`/* setPostImages:previousImages */ WITH readable AS (`
  statement.append(readablePostImages(postId))
  statement.append(sql`)
    SELECT pi.image_id, pi.order_index, pi.caption,
      readable.image_id IS NOT NULL AS eligible,
      EXISTS (
        SELECT 1 FROM view_publicly_projected_image_placements delivery
        WHERE delivery.placement_id = readable.placement_id
          AND delivery.placement_revision = readable.placement_revision
          AND delivery.image_id = pi.image_id
      ) AS projected
    FROM post_images pi
    LEFT JOIN readable ON readable.image_id = pi.image_id
    WHERE pi.post_id = ${postId}
    ORDER BY pi.order_index
  `)
  const { rows } = await query<
    Pick<PostImagePlacement, 'image_id' | 'order_index' | 'caption'> & {
      eligible: boolean
      projected: boolean
    }
  >(statement)
  const baseline = expected
    .toSorted((a, b) => a.order_index - b.order_index)
    .map(image => ({ ...image, caption: image.caption ?? '' }))
  if (
    !postImagesEqual(rows, baseline) &&
    !postImagesEqual(
      rows.filter(row => row.projected),
      baseline,
    ) &&
    (getMediaDeliveryEdgeEnforcementMode() === 'enforce' ||
      !postImagesEqual(
        rows.filter(row => row.eligible),
        baseline,
      ))
  ) {
    throw createCodedError(409, 'Post images changed', POST_IMAGES_CHANGED)
  }
  return rows
}
