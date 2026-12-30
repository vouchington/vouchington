import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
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
    WHERE id = ${imageId}`
  if (!flagged) {
    // Recheck the target row itself too: PostgreSQL rechecks it after a lock wait, unlike the subquery.
    statement.append(sql`
      AND deleted_at IS NULL
      AND is_flagged_by_openai_omni_moderation IS DISTINCT FROM TRUE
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

export async function loadHashQuarantineState(
  sha256: Buffer,
  s3Key?: string,
  options?: { query?: QueryExecutor },
): Promise<{
  needsQuarantine: boolean
  alreadyQuarantinedForKey: boolean
}> {
  const query = options?.query ?? write
  const { rows } = await query<{
    needs_quarantine: boolean
    already_quarantined_for_key: boolean
  }>(sql`/* loadHashQuarantineState */
    SELECT
      EXISTS (
        SELECT 1
        FROM images
        WHERE sha_256 = ${sha256}
          AND (
            quarantine_pending_at IS NOT NULL
            OR quarantined_at IS NOT NULL
            OR (
              is_flagged_by_openai_omni_moderation IS TRUE
              AND EXISTS (
                SELECT 1
                FROM jsonb_array_elements(COALESCE(openai_omni_moderation_results, '[]'::jsonb)) AS entry
                WHERE (entry->'categories'->>'sexual/minors')::boolean IS TRUE
              )
            )
          )
      ) AS needs_quarantine,
      CASE
        WHEN ${s3Key ?? null}::text IS NULL THEN FALSE
        ELSE EXISTS (
          SELECT 1
          FROM images
          WHERE sha_256 = ${sha256}
            AND s3_key = ${s3Key ?? null}::text
            AND quarantined_at IS NOT NULL
        )
      END AS already_quarantined_for_key
  `)
  return {
    needsQuarantine: rows[0]?.needs_quarantine ?? false,
    alreadyQuarantinedForKey: rows[0]?.already_quarantined_for_key ?? false,
  }
}

/**
 * Records that no live copy of a flagged file is left, so the recovery sweep skips this hash. Marks
 * one bounded page; the sweep selects the hash again while more flagged rows are unmarked.
 */
export async function markFlaggedHashDeletionCompleted(
  sha256: Buffer,
  limit: number,
): Promise<void> {
  await write(sql`/* markFlaggedHashDeletionCompleted */
    UPDATE images
    SET flagged_hash_deletion_completed_at = CURRENT_TIMESTAMP
    WHERE id IN (
      SELECT id FROM images
      WHERE sha_256 = ${sha256}
        AND is_flagged_by_openai_omni_moderation IS TRUE
        AND flagged_hash_deletion_completed_at IS NULL
      ORDER BY id
      LIMIT ${limit}
    )
  `)
}
