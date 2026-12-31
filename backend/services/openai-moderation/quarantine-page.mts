import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import onError from '@modules/on-error'
import * as imageS3 from '@services/images/s3'
import sql from 'sql-template-strings'
import { loadHashQuarantineState } from './image-moderation-queries.mts'
import { getOpenaiModerationWorkLimit } from './work-limits.mts'

export type QuarantinePageRow = {
  id: string
  s3_key: string
  quarantined_at: Date | null
}

/**
 * Copies each stored file on the page to quarantine and returns the ids of the rows that are safe to
 * delete. One file that cannot be copied does not hold back the rows of the others.
 */
export async function quarantineFlaggedPage(
  page: readonly QuarantinePageRow[],
): Promise<Set<string>> {
  const ids = page.map(row => row.id)
  await using transaction = await beginTransaction()
  await transaction(sql`/* markImagesQuarantinePending */
    UPDATE images
    SET quarantine_pending_at = COALESCE(quarantine_pending_at, NOW())
    WHERE id = ANY(${ids}::uuid[]) AND deleted_at IS NULL
  `)
  await transaction.commit()

  const confirmedKeys: string[] = []
  const missingKeys: string[] = []
  for (const s3Key of new Set(page.map(row => row.s3_key))) {
    const alreadyQuarantined = page.some(row => row.s3_key === s3Key && row.quarantined_at !== null)
    if (!alreadyQuarantined) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- confirm each distinct quarantine copy before deleting any row referencing it
        await imageS3.copyImageToQuarantine({ s3_key: s3Key })
      } catch (err) {
        onError(err as Error)
        if (isMissingS3ObjectError(err)) missingKeys.push(s3Key)
        continue
      }
    }
    confirmedKeys.push(s3Key)
  }
  if (confirmedKeys.length > 0) {
    await write(sql`/* deleteFlaggedImage:quarantined */
      UPDATE images
      SET quarantined_at = COALESCE(quarantined_at, NOW()), quarantine_s3_key = s3_key
      WHERE id = ANY(${ids}::uuid[])
        AND s3_key = ANY(${confirmedKeys}::text[])
        AND quarantine_pending_at IS NOT NULL
    `)
  }
  const settledIds = new Set(
    missingKeys.length > 0 ? await settleFailedUploads(ids, missingKeys) : [],
  )
  for (const row of page) {
    if (confirmedKeys.includes(row.s3_key)) settledIds.add(row.id)
  }
  return settledIds
}

/**
 * Cleanup deletes a failed upload's stored file but keeps its row, so there is nothing left to
 * quarantine. Any other row with a missing file stays pending: its upload may not be written yet.
 */
async function settleFailedUploads(
  ids: readonly string[],
  missingKeys: readonly string[],
): Promise<string[]> {
  const { rows } = await write<{ id: string }>(sql`/* settleFailedUploadsWithoutFile */
    UPDATE images
    SET quarantine_pending_at = NULL
    WHERE id = ANY(${ids}::uuid[])
      AND s3_key = ANY(${missingKeys}::text[])
      AND upload_failed_at IS NOT NULL
      AND quarantined_at IS NULL
    RETURNING id
  `)
  return rows.map(row => row.id)
}

/**
 * Finish a late CSAM quarantine copy on an already-deleted row.
 * Returns true when settled (confirmed or source permanently gone), false when transient failure
 * leaves quarantine_pending_at set for the reconciler to retry.
 */
export async function reconcileDeletedPendingQuarantine(
  image: { id: string; sha_256: Buffer | null; s3_key: string },
  options?: { throwOnTransientError?: boolean },
): Promise<boolean> {
  if (image.sha_256) {
    const state = await loadHashQuarantineState(image.sha_256, image.s3_key)
    if (state.alreadyQuarantinedForKey) {
      await write(sql`/* confirmLateDeletedImageQuarantineFromSibling */
        UPDATE images
        SET quarantine_pending_at = COALESCE(quarantine_pending_at, NOW()),
            quarantined_at = COALESCE(quarantined_at, NOW()),
            quarantine_s3_key = ${image.s3_key},
            upload_source_deleted_at = NULL
        WHERE id = ${image.id}
      `)
      return true
    }
  }
  await write(sql`/* markLateDeletedImageQuarantinePending */
    UPDATE images
    SET quarantine_pending_at = COALESCE(quarantine_pending_at, NOW())
    WHERE id = ${image.id}
  `)
  try {
    await imageS3.copyImageToQuarantine({ s3_key: image.s3_key })
  } catch (err) {
    // Two concurrent moderation calls on the same bytes can disagree: if another call flags
    // a non-CSAM category and removes every copy first, a later sexual/minors result finds no
    // file left to quarantine. Clear pending so this row is not retried forever.
    if (isMissingS3ObjectError(err)) {
      await write(sql`/* clearMissingLateDeletedImageQuarantinePending */
        UPDATE images
        SET quarantine_pending_at = NULL
        WHERE id = ${image.id} AND quarantined_at IS NULL
      `)
      onError(err instanceof Error ? err : new Error(String(err)))
      return true
    }
    if (options?.throwOnTransientError) throw err
    onError(err instanceof Error ? err : new Error(String(err)))
    return false
  }
  // Clear upload_source_deleted_at so the staged sweep retries retiring the storage object
  // if this deleted row was the last holder keeping it active.
  await write(sql`/* confirmLateDeletedImageQuarantine */
    UPDATE images
    SET quarantined_at = COALESCE(quarantined_at, NOW()),
        quarantine_s3_key = ${image.s3_key},
        upload_source_deleted_at = NULL
    WHERE id = ${image.id}
  `)
  return true
}

/** Only a missing source key. A missing bucket is also a 404, and must be retried instead. */
function isMissingS3ObjectError(err: unknown): boolean {
  return err instanceof Error && err.name === 'NoSuchKey'
}

type PendingPageOptions = {
  query?: QueryExecutor
  /** Limits the page to these images. */
  imageIds?: readonly string[]
}

export async function listPendingImageQuarantinePage({
  query = write,
  imageIds,
}: PendingPageOptions = {}): Promise<Array<{ id: string }>> {
  const batchSize = getOpenaiModerationWorkLimit('image_quarantine_batch_size')
  const statement = sql`/* reconcilePendingImageQuarantines */
    SELECT id FROM images
    WHERE quarantine_pending_at IS NOT NULL AND quarantined_at IS NULL`
  if (imageIds) statement.append(sql` AND id = ANY(${imageIds}::uuid[])`)
  statement.append(sql`
    ORDER BY flagged_recovery_attempted_at NULLS FIRST, quarantine_pending_at, id
    LIMIT ${batchSize}`)
  const { rows } = await query<{ id: string }>(statement)
  return rows
}

export async function listPendingFlaggedHashDeletionPage({
  query = write,
  imageIds,
}: PendingPageOptions = {}): Promise<Array<{ id: string; sha_256: Buffer }>> {
  const batchSize = getOpenaiModerationWorkLimit('image_quarantine_batch_size')
  const statement = sql`/* listPendingFlaggedHashDeletionPage */
    SELECT id, sha_256 FROM images
    WHERE is_flagged_by_openai_omni_moderation IS TRUE
      AND flagged_hash_deletion_completed_at IS NULL
      AND sha_256 IS NOT NULL`
  if (imageIds) statement.append(sql` AND id = ANY(${imageIds}::uuid[])`)
  statement.append(sql`
    ORDER BY flagged_recovery_attempted_at NULLS FIRST, openai_omni_moderation_created_at, id
    LIMIT ${batchSize}`)
  const { rows } = await query<{ id: string; sha_256: Buffer }>(statement)
  return rows
}
