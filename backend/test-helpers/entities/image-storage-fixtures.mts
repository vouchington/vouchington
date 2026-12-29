import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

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
