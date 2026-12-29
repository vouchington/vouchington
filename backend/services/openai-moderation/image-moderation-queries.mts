import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function applyImageOpenAIModerationResults(
  imageId: string,
  results: unknown,
  flagged: boolean,
): Promise<boolean> {
  await using transaction = await beginTransaction()
  const statement = sql`/* applyImageOpenAIModerationResults */
    UPDATE images
    SET openai_omni_moderation_results = ${JSON.stringify(results)}::jsonb,
        is_flagged_by_openai_omni_moderation = ${flagged},
        openai_omni_moderation_created_at = NOW()
    WHERE id = ${imageId}
      AND deleted_at IS NULL`
  if (!flagged) {
    statement.append(sql`
      AND (
        sha_256 IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM images other
          WHERE other.sha_256 = images.sha_256
            AND other.is_flagged_by_openai_omni_moderation IS TRUE
        )
      )`)
  }
  statement.append(sql` RETURNING id`)
  const { rows } = await transaction(statement)
  await transaction.commit()
  return rows.length > 0
}

export async function isImageOpenAIModerationUpToDate(imageId: string): Promise<boolean> {
  // A lagging replica would repeat the paid moderation call after a result was stored.
  const { rows } = await write(sql`/* isImageOpenAIModerationUpToDate */
    SELECT 1
    FROM images
    WHERE id = ${imageId}
      AND openai_omni_moderation_results IS NOT NULL
      AND is_flagged_by_openai_omni_moderation IS NOT NULL
      AND openai_omni_moderation_created_at IS NOT NULL
  `)

  return rows.length > 0
}

export async function findExistingImageOpenAIModeration(
  sha256: Buffer | null,
): Promise<{ results: unknown; flagged: boolean } | null> {
  if (!sha256) return null
  // Primary read including deleted rows so a flagged verdict always wins and only complete verdicts are reused.
  const { rows } = await write<{
    openai_omni_moderation_results: unknown
    is_flagged_by_openai_omni_moderation: boolean
  }>(sql`/* findExistingImageOpenAIModeration */
    SELECT openai_omni_moderation_results, is_flagged_by_openai_omni_moderation
    FROM images
    WHERE sha_256 = ${sha256}
      AND openai_omni_moderation_results IS NOT NULL
      AND is_flagged_by_openai_omni_moderation IS NOT NULL
      AND openai_omni_moderation_created_at IS NOT NULL
    ORDER BY is_flagged_by_openai_omni_moderation DESC, openai_omni_moderation_created_at DESC
    LIMIT 1
  `)

  if (rows.length === 0) return null

  return {
    results: rows[0].openai_omni_moderation_results,
    flagged: rows[0].is_flagged_by_openai_omni_moderation,
  }
}
