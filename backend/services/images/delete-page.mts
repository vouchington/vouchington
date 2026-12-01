import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { runSequentially } from '@modules/utils/run-sequentially'
import { enqueueBulkOnPostUpdated } from '@queues/entity-listeners/enqueues'
import type { ImageDeletionRetirementCursor } from '@queues/background/enqueues/image-deletion-jobs'
import { enqueueImageDeletionPage } from '@queues/background/enqueues/image-deletion'
import { invalidate } from '@services/entity-cache/invalidate'
import { resetPostClearance } from '@services/post-clearance'
import { recordPostPublicationChange } from '@services/post-publication'
import { createPostModerationContent } from '@services/posts/content'
import { getPostModerationInput } from '@services/posts/moderation-input'
import sql from 'sql-template-strings'
import { acknowledgeDeletionPage, admitDeletionEffect } from './delete-page-acknowledge.mts'
import { retireDeletedImagePlacementPage } from './delete-placement-retirement.mts'
import { createImageDeletionPostRevision } from './delete-revisions.mts'
import { cleanupDeletedImageStorage } from './delete-storage-cleanup.mts'
import { getImagesWorkLimit } from './work-limits.mts'

export type ImageDeletionOptions = {
  beginTransaction?: typeof beginTransaction
  reportAdmissionFailure?: true
  retirement?: ImageDeletionRetirementCursor
}

type DeletionImage = {
  id: string
  s3_key: string
  sha_256: Buffer | null
  upload_staged_at: Date | null
  upload_promoted_at: Date | null
  deletion_post_cursor: string | null
  deletion_posts_completed_at: Date | null
  quarantine_pending_at: Date | null
  quarantined_at: Date | null
}

/** One durable page. An unacknowledged fanout is replayed before any later post mutation. */
export async function processImageDeletionPage(
  imageId: string,
  options: ImageDeletionOptions = {},
): Promise<void> {
  const startTransaction = options.beginTransaction ?? beginTransaction
  const limit = getImagesWorkLimit('deletion_page_size')
  await using transaction = await startTransaction()
  const { rows: images } = await transaction<DeletionImage>(sql`/* processImageDeletionPage:image */
    SELECT id, s3_key, sha_256, upload_staged_at, upload_promoted_at,
      deletion_post_cursor, deletion_posts_completed_at,
      quarantine_pending_at, quarantined_at
    FROM images WHERE id = ${imageId} AND deleted_at IS NOT NULL`)
  let image = images[0]
  if (!image) {
    await transaction.commit()
    return
  }
  if (image.quarantine_pending_at && !image.quarantined_at)
    throw new Error('Image quarantine copy is not confirmed')
  // The deleted asset is already unavailable. Finish both bounded placement walks before
  // post completion or irreversible storage cleanup, carrying their independent cursor in the job.
  const retirement = options.retirement ?? { family: 'post' }
  const nextRetirement = await retireDeletedImagePlacementPage(imageId, retirement, transaction)
  if (nextRetirement) {
    await transaction.commit()
    await admitDeletionEffect(async () => {
      await enqueueImageDeletionPage(imageId, image.deletion_post_cursor, undefined, nextRetirement)
    }, options.reportAdmissionFailure)
    return
  }
  if (image.deletion_posts_completed_at) {
    await transaction.commit()
    await cleanupDeletedImageStorage(image)
    return
  }
  const { rows: pending } = await transaction<{
    post_id: string
  }>(sql`/* processImageDeletionPage:pending */
    SELECT post_id FROM image_deletion_post_updates WHERE image_id = ${imageId}
    ORDER BY post_id LIMIT ${limit}`)
  let postIds = pending.map(row => row.post_id)
  let cursor = image.deletion_post_cursor
  if (postIds.length === 0) {
    // lock-reason: prevents: concurrent deletion pages resetting the same posts or regressing deletion_post_cursor; writer: processImageDeletionPage advancing deletion_post_cursor or marking deletion_posts_completed_at.
    const { rows: lockedImages } =
      await transaction<DeletionImage>(sql`/* processImageDeletionPage:lock */
      SELECT id, s3_key, sha_256, upload_staged_at, upload_promoted_at,
        deletion_post_cursor, deletion_posts_completed_at,
        quarantine_pending_at, quarantined_at
      FROM images WHERE id = ${imageId} AND deleted_at IS NOT NULL FOR NO KEY UPDATE`)
    const lockedImage = lockedImages[0]
    if (!lockedImage) {
      await transaction.commit()
      return
    }
    if (lockedImage.quarantine_pending_at && !lockedImage.quarantined_at)
      throw new Error('Image quarantine copy is not confirmed')
    if (lockedImage.deletion_posts_completed_at) {
      await transaction.commit()
      await cleanupDeletedImageStorage(lockedImage)
      return
    }
    image = lockedImage
    cursor = lockedImage.deletion_post_cursor
    const { rows: lockedPending } = await transaction<{
      post_id: string
    }>(sql`/* processImageDeletionPage:pendingLocked */
      SELECT post_id FROM image_deletion_post_updates WHERE image_id = ${imageId}
      ORDER BY post_id LIMIT ${limit}`)
    postIds = lockedPending.map(row => row.post_id)
    if (postIds.length === 0) {
      const pageQuery = sql`/* processImageDeletionPage:posts */ SELECT post_id FROM post_images WHERE image_id = ${imageId}`
      if (cursor) pageQuery.append(sql` AND post_id > ${cursor}`)
      pageQuery.append(sql` ORDER BY post_id LIMIT ${limit}`)
      const { rows } = await transaction<{ post_id: string }>(pageQuery)
      postIds = rows.map(row => row.post_id)
      if (postIds.length === 0) {
        await runSequentially([
          () =>
            transaction(
              sql`/* processImageDeletionPage:complete */ UPDATE images SET deletion_posts_completed_at = CURRENT_TIMESTAMP WHERE id = ${imageId} AND deletion_posts_completed_at IS NULL`,
            ),
          () => transaction.commit(),
          () => cleanupDeletedImageStorage(lockedImage),
        ])
        return
      }
      await resetDeletionPostPage(transaction, imageId, postIds)
      cursor = postIds.at(-1)!
      await transaction(
        sql`/* processImageDeletionPage:receipt */ INSERT INTO image_deletion_post_updates (image_id, post_id) SELECT ${imageId}, unnest(${postIds}::uuid[]) ON CONFLICT DO NOTHING`,
      )
      await transaction(
        sql`/* processImageDeletionPage:advance */ UPDATE images SET deletion_post_cursor = ${cursor} WHERE id = ${imageId}`,
      )
    }
  }
  await transaction.commit()
  // The reset committed with the page, so no listener resets it again; evict the cached posts here.
  if (postIds.length > 0) await invalidate.posts(...postIds)
  const admitted = await admitDeletionEffect(async () => {
    await enqueueBulkOnPostUpdated(postIds.map(id => ({ id, contentChanged: true })))
  }, options.reportAdmissionFailure)
  if (!admitted) return
  const { complete, currentCursor } = await acknowledgeDeletionPage(
    startTransaction,
    imageId,
    postIds,
    cursor,
  )
  if (complete) await cleanupDeletedImageStorage(image)
  else
    await admitDeletionEffect(async () => {
      await enqueueImageDeletionPage(imageId, currentCursor, postIds.at(-1), {
        family: 'complete',
      })
    }, options.reportAdmissionFailure)
}

async function resetDeletionPostPage(
  transaction: TransactionQuery,
  imageId: string,
  postIds: readonly string[],
): Promise<void> {
  /* oxlint-disable no-await-in-loop -- the bounded page uses one transaction connection and each post revision depends on its preceding reset */
  for (const postId of postIds) {
    // no-mistakes-disable-next-line query-reached-per-item: the DynamicConfig-bounded page must preserve each locked post clearance transition and its publication capture atomically
    const clearanceChanged = await resetPostClearance(postId, null, { query: transaction })
    // no-mistakes-disable-next-line query-reached-per-item: moderation content must be read after this bounded page post resets clearance on the transaction connection
    const post = await getPostModerationInput(postId, { query: transaction })
    if (!post) continue
    const { content_sha256 } = createPostModerationContent(post)
    // no-mistakes-disable-next-line query-reached-per-item: each DynamicConfig-bounded post rehash commits on the shared page transaction immediately after its clearance reset
    await transaction(
      sql`/* processImageDeletionPage:rehash */ UPDATE posts SET llm_moderation_content_sha256 = ${content_sha256} WHERE id = ${postId}`,
    )
    if (!clearanceChanged) {
      await recordPostPublicationChange(transaction, {
        scope: { type: 'post', postId },
        reason: 'post_content_reset',
      })
    }
    // no-mistakes-disable-next-line query-reached-per-item: attachment order must be read on the shared page transaction before creating this bounded post's deletion revision
    const { rows: attachments } = await transaction<{ image_id: string }>(
      sql`/* processImageDeletionPage:attachments */ SELECT image_id FROM post_images WHERE post_id = ${postId} ORDER BY order_index`,
    )
    // no-mistakes-disable-next-line query-reached-per-item: one history revision per bounded locked post commits with the page cursor
    await createImageDeletionPostRevision(
      postId,
      attachments.map(row => row.image_id),
      imageId,
      { query: transaction },
    )
  }
  /* oxlint-enable no-await-in-loop */
}
