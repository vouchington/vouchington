import type { TransactionQuery } from '@data-stores/psql/types'
import { readExpectedPostImages } from './saved-post-images.mts'
import type { PostImageInput } from './images-types.mts'
import { getLockedPostImagePublicationState } from './image-publication-state.mts'
import { imageDeliveryAuthorityStartedSql } from '@services/media-delivery-safety'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export async function lockPostImageAdmission(
  query: TransactionQuery,
  imageIds: string[],
): Promise<void> {
  if (!imageIds.length) return
  // The share-lock statement also records that delivery authority has started.
  const statement = sql`/* setPostImages:lockImages */
    SELECT id, `
  statement.append(imageDeliveryAuthorityStartedSql())
  statement.append(sql` AS authority_started
    FROM images WHERE id = ANY(${imageIds}::uuid[])
      AND upload_completed_at IS NOT NULL AND deleted_at IS NULL AND quarantine_pending_at IS NULL
    ORDER BY id
  `)
  const { rows } = await query<{ id: string }>(statement)
  assert(rows.length === imageIds.length, 400, 'Image not found or not complete')
}

export async function prepareLockedPostImageUpdate(
  query: TransactionQuery,
  postId: string,
  expectedImages: PostImageInput[],
) {
  const postState = await getLockedPostImagePublicationState(query, postId)
  const previousImages = await readExpectedPostImages(query, postId, expectedImages)
  return { postState, previousImages }
}
