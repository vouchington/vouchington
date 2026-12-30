import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { attachActiveImageStorageObject } from '../../services/images/storage-objects.mts'

export async function markTestImagePromoted(imageId: string): Promise<void> {
  await write(
    sql`/* testHelper:markTestImagePromoted */
    UPDATE images SET upload_promoted_at = NOW() WHERE id = ${imageId}`,
  )
}

export async function softDeleteTestImage(imageId: string): Promise<void> {
  await write(
    sql`/* testHelper:softDeleteTestImage */
    UPDATE images SET deleted_at = NOW() WHERE id = ${imageId}`,
  )
}

export async function imageStorageObjectExists(keyOrId: {
  s3Key?: string
  id?: string
}): Promise<boolean> {
  const { rows } = keyOrId.id
    ? await write(
        sql`/* testHelper:storageExistsById */ SELECT 1 FROM image_storage_objects WHERE id = ${keyOrId.id}`,
      )
    : await write(
        sql`/* testHelper:storageExistsByKey */ SELECT 1 FROM image_storage_objects WHERE s3_key = ${keyOrId.s3Key}`,
      )
  return rows.length > 0
}

export async function insertTestImageStorageObject(
  sha256: Buffer,
  options: { retired?: boolean } = {},
): Promise<{ id: string; s3_key: string }> {
  const { rows } = await write<{ id: string; s3_key: string }>(
    sql`/* testHelper:insertStorageObject */
    WITH minted AS (SELECT uuidv7() AS id)
    INSERT INTO image_storage_objects (id, sha_256, s3_key, retired_at)
    SELECT id, ${sha256}, encode(${sha256}, 'hex') || '-' || id::text,
      CASE WHEN ${options.retired ?? false} THEN NOW() ELSE NULL END
    FROM minted
    RETURNING id, s3_key`,
  )
  return rows[0]!
}

export async function resetTestImageToSharedUnmoderated(
  imageId: string,
  sha256: Buffer,
  s3Key: string,
): Promise<void> {
  await write(
    sql`/* testHelper:resetSharedUnmoderated */
    UPDATE images
    SET sha_256 = ${sha256},
        s3_key = ${s3Key},
        openai_omni_moderation_results = NULL,
        is_flagged_by_openai_omni_moderation = NULL,
        openai_omni_moderation_created_at = NULL
    WHERE id = ${imageId}`,
  )
}

export async function getImageFlaggedHashDeletionCompletedAt(
  imageId: string,
): Promise<Date | null> {
  const { rows } = await write<{ flagged_hash_deletion_completed_at: Date | null }>(
    sql`/* testHelper:getFlaggedHashDeletionCompletedAt */
    SELECT flagged_hash_deletion_completed_at FROM images WHERE id = ${imageId}`,
  )
  return rows[0]?.flagged_hash_deletion_completed_at ?? null
}

/** Bound a retiredStorage sweep window tightly to the rows created by one test. */
export async function getRetiredStorageWindowForIds(ids: readonly string[]) {
  const { rows } = await write<{ id: string; staged_at: string }>(
    sql`/* testHelper:retiredStorageWindow */
    SELECT id, to_char(retired_at AT TIME ZONE 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS staged_at
    FROM image_storage_objects
    WHERE id = ANY(${ids}::uuid[]) AND retired_at IS NOT NULL
    ORDER BY retired_at, id`,
  )
  const first = rows[0]
  const last = rows.at(-1)
  if (!first || !last) throw new Error('Expected retired storage rows for window')
  const firstInt = BigInt(`0x${first.id.replaceAll('-', '')}`)
  const afterHex = (firstInt - 1n).toString(16).padStart(32, '0')
  const afterId = `${afterHex.slice(0, 8)}-${afterHex.slice(8, 12)}-${afterHex.slice(12, 16)}-${afterHex.slice(16, 20)}-${afterHex.slice(20)}`
  return {
    upper: { id: last.id, stagedAt: last.staged_at },
    after: { id: afterId, stagedAt: first.staged_at },
    done: false,
  }
}

/** Hold an upload transaction between attachActiveImageStorageObject and inserting its live row. */
export function startHeldImageStorageAttach(userId: string, sha256: Buffer) {
  const attached = Promise.withResolvers<{ s3Key: string }>()
  const release = Promise.withResolvers<void>()
  const done = (async () => {
    await using transaction = await beginTransaction()
    const storage = await attachActiveImageStorageObject(transaction, sha256)
    attached.resolve({ s3Key: storage.s3_key })
    await release.promise
    await transaction(
      sql`/* testHelper:heldAttachInsertImage */
      INSERT INTO images (id, created_by_id, sha_256, s3_key, data, upload_started_at, upload_promoted_at, upload_completed_at)
      VALUES (uuidv7(), ${userId}, ${sha256}, ${storage.s3_key}, '{}', NOW(), NOW(), NOW())`,
    )
    await transaction.commit()
    return storage.s3_key
  })()
  return { attached: attached.promise, release: release.resolve, done }
}

/** Wait until retireImageStorageObjectIfUnused is blocked on a Postgres row lock. */
export async function waitForRetireStorageLockWait(timeoutMs = 2000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    // oxlint-disable-next-line no-await-in-loop -- polling pg_stat_activity until Postgres records the row-lock waiter
    const { rows } = await write<{ waiting: number }>(
      sql`/* testHelper:waitForRetireStorageLockWait */
      SELECT 1 AS waiting
      FROM pg_stat_activity
      WHERE wait_event_type = 'Lock'
        AND query LIKE '%retireImageStorageObjectIfUnused:lock%'
      LIMIT 1`,
    )
    if (rows.length > 0) return true
    await new Promise(resolve => {
      setTimeout(resolve, 10)
    })
  }
  return false
}

export async function setTestImageModerationRow(
  imageId: string,
  input: {
    results: unknown
    flagged: boolean
    createdAt?: 'now' | null
    deleted?: boolean
  },
): Promise<void> {
  const createdNow = input.createdAt !== null
  const deleted = input.deleted ?? false
  await write(
    sql`/* testHelper:setModerationRow */
    UPDATE images
    SET deleted_at = CASE WHEN ${deleted} THEN COALESCE(deleted_at, NOW()) ELSE deleted_at END,
        openai_omni_moderation_results = ${JSON.stringify(input.results)}::jsonb,
        is_flagged_by_openai_omni_moderation = ${input.flagged},
        openai_omni_moderation_created_at = CASE WHEN ${createdNow} THEN NOW() ELSE NULL END
    WHERE id = ${imageId}`,
  )
}
