import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import { runSequentially } from '@modules/utils/run-sequentially'
import { enqueueBulkOnPostUpdated } from '@queues/entity-listeners/enqueues'
import type { ImageDeletionRetirementCursor } from '@queues/background/enqueues/image-deletion-jobs'
import { enqueueImageDeletionPage } from '@queues/background/enqueues/image-deletion'
import { invalidate } from '@services/entity-cache/invalidate'
import { resetPostClearance } from '@services/post-clearance'
import { recordPostPublicationChanges } from '@services/post-publication'
import sql from 'sql-template-strings'
import { acknowledgeDeletionPage, admitDeletionEffect } from './delete-page-acknowledge.mts'
import { retireDeletedImagePlacementPage } from './delete-placement-retirement.mts'
import { prepareImageDeletionPostRevisions } from './delete-revisions.mts'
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
  const limit = Math.min(getImagesWorkLimit('deletion_page_size'), 1000)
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
      const pageQuery = sql`/* processImageDeletionPage:posts */ SELECT post_id
        FROM post_images JOIN posts ON posts.id = post_images.post_id
        WHERE image_id = ${imageId}`
      if (cursor) pageQuery.append(sql` AND post_id > ${cursor}`)
      // lock-reason: prevents: stale hashes and attachment revisions on pending posts skipped by clearance reset; writer: updatePost and setPostImages lock posts before editing attachments.
      pageQuery.append(sql` ORDER BY post_id LIMIT ${limit} FOR NO KEY UPDATE OF posts`)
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
  const changed = new Set<string>()
  /* oxlint-disable no-await-in-loop -- acquire clearance versions in ascending post ID order */
  for (const postId of postIds) {
    // no-mistakes-disable-next-line query-reached-per-item: each locked post in the capped page needs its conditional version advance before the reset receipt and publication capture. Proof-expiry rejections must stay in force
    const clearanceChanged = await resetPostClearance(postId, null, { query: transaction })
    if (clearanceChanged) changed.add(postId)
  }
  /* oxlint-enable no-await-in-loop */
  const { ids, hashes, changes } = await prepareImageDeletionPostRevisions(
    transaction,
    postIds,
    imageId,
  )
  if (!ids.length) return
  await transaction(sql`/* processImageDeletionPage:rehash */
    UPDATE posts SET llm_moderation_content_sha256 = input.hash
    FROM unnest(${ids}::uuid[], ${hashes}::bytea[]) AS input(id, hash)
    WHERE posts.id = input.id`)
  await transaction(sql`/* processImageDeletionPage:revisions */
    INSERT INTO post_revisions (post_id, revision_type, revised_by_id, changes)
    SELECT id, 'update', NULL, changes FROM unnest(${ids}::uuid[], ${changes}::jsonb[]) AS input(id, changes)`)
  const unchanged = ids.filter(postId => !changed.has(postId))
  if (unchanged.length > 0)
    await recordPostPublicationChanges(
      transaction,
      'post_content_reset',
      unchanged.map(postId => ({ postId })),
    )
}
