import { randomBytes } from 'node:crypto'
import { write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function registerTestImageStorageObject(
  sha256: Buffer,
  query: QueryExecutor = write,
): Promise<{ id: string; s3Key: string }> {
  await query(
    sql`/* registerTestImageStorageObject:insert */
    INSERT INTO image_storage_objects (id, sha_256, s3_key)
    SELECT minted.id, ${sha256}, encode(${sha256}, 'hex') || '-' || minted.id::text
    FROM (SELECT uuidv7() AS id) minted
    ON CONFLICT (sha_256) WHERE retired_at IS NULL DO NOTHING
  `,
  )
  const { rows } = await query<{ id: string; s3_key: string }>(
    sql`/* registerTestImageStorageObject:select */
    SELECT id, s3_key FROM image_storage_objects
    WHERE sha_256 = ${sha256} AND retired_at IS NULL
    LIMIT 1
  `,
  )
  if (!rows[0]) throw new Error('Test image storage object was not registered')
  return { id: rows[0].id, s3Key: rows[0].s3_key }
}

export async function insertTestImage(userId: string, id?: string): Promise<string> {
  const sha256 = randomBytes(32)
  const { s3Key } = await registerTestImageStorageObject(sha256)
  const { rows } = await write<{ id: string }>(
    sql`/* insertTestImage */
    INSERT INTO images (
      id, created_by_id, sha_256, upload_started_at, upload_completed_at, data, s3_key,
      openai_omni_moderation_results, is_flagged_by_openai_omni_moderation, openai_omni_moderation_created_at
    )
    VALUES (COALESCE(${id ?? null}::uuid, uuidv7()), ${userId}, ${sha256}, NOW(), NOW(), '{}', ${s3Key}, '[]'::jsonb, false, NOW())
    RETURNING id
  `,
  )
  return rows[0].id
}

export async function insertTestImageWithSha256(
  userId: string,
): Promise<{ id: string; sha256: Buffer }> {
  const sha256 = randomBytes(32)
  const { s3Key } = await registerTestImageStorageObject(sha256)
  const { rows } = await write<{ id: string }>(
    sql`/* insertTestImageWithSha256 */
    INSERT INTO images (
      created_by_id, sha_256, upload_started_at, upload_completed_at, data, s3_key,
      openai_omni_moderation_results, is_flagged_by_openai_omni_moderation, openai_omni_moderation_created_at
    )
    VALUES (${userId}, ${sha256}, NOW(), NOW(), '{}', ${s3Key}, '[]'::jsonb, false, NOW())
    RETURNING id
  `,
  )
  return { id: rows[0].id, sha256 }
}

/** An explicit owned UUID lets native cursor fixtures reserve a closed adjacent key interval. */
export async function insertTestStagedImage(
  userId: string,
  options: { id: string; stagedAt: Date },
): Promise<string> {
  const { rows } = await write<{ id: string }>(
    sql`/* insertTestStagedImage */
    INSERT INTO images (id, created_by_id, sha_256, data, s3_key, upload_staged_at)
    VALUES (${options.id}, ${userId}, NULL, '{}', ${options.id}, ${options.stagedAt})
    RETURNING id
  `,
  )
  if (!rows[0]) throw new Error('Staged image fixture was not inserted')
  return rows[0].id
}
