import { getEmbeddingThreshold } from '@services/embeddings/thresholds'
import onError from '@modules/on-error'
import { beginTransaction, read, readPool } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { SpamSignalResult } from './types.mts'
import { getSpamDetectionWorkLimit } from './work-limits.mts'

/** Read once per probe so EXPLAIN can replay the same transaction-local pgvector settings. */
export function getSimilarityScanSettings() {
  return {
    'hnsw.iterative_scan': 'relaxed_order',
    'hnsw.max_scan_tuples': String(
      getSpamDetectionWorkLimit('embeddings_similarity_max_scan_tuples'),
    ),
  } as const
}

export async function checkContentHashDuplicate(
  contentSha256: Buffer,
  userId: string,
): Promise<SpamSignalResult> {
  const lookbackDays = getSpamDetectionWorkLimit('content_hash_lookback_days')
  const { rows } = await read(sql`/* checkContentHashDuplicate */
    SELECT 1
    FROM posts
    WHERE llm_moderation_content_sha256 = ${contentSha256}
      AND id >= fn_min_uuidv7(CURRENT_TIMESTAMP - make_interval(days => ${lookbackDays}::int))
      AND created_by_id != ${userId}
    LIMIT 1
  `)

  const flagged = rows.length > 0
  return {
    signal: 'content_hash_duplicate',
    score: flagged ? 1.0 : 0.0,
    flagged,
  }
}

export async function checkEmbeddingsSimilarity(
  postId: string,
  userId: string,
): Promise<SpamSignalResult> {
  // Best-effort: if embeddings aren't ready, return safe default
  try {
    const settings = getSimilarityScanSettings()
    const lookbackDays = getSpamDetectionWorkLimit('embeddings_similarity_lookback_days')
    // The id window and the author filters drop rows from an approximate top-k, so the scan keeps
    // walking the index until it has enough survivors (bounded by max_scan_tuples).
    await using transaction = await beginTransaction({ client: readPool })
    await transaction(sql`/* checkEmbeddingsSimilarity settings */
      SELECT set_config('hnsw.iterative_scan', ${settings['hnsw.iterative_scan']}, true),
             set_config('hnsw.max_scan_tuples', ${settings['hnsw.max_scan_tuples']}, true)`)
    const { rows } = await transaction(sql`/* checkEmbeddingsSimilarity */
      -- nearest 10 other-user posts; the threshold decides within them
      SELECT 1
      FROM (
        SELECT gemini_embedding_2_embedding AS embedding
        FROM posts
        WHERE id = ${postId}
          AND gemini_embedding_2_embedding IS NOT NULL
          AND (gemini_embedding_2_embedding <=> gemini_embedding_2_embedding) = 0
        LIMIT 1
      ) source,
      LATERAL (
        SELECT p.gemini_embedding_2_embedding <=> source.embedding AS distance
        FROM posts p
        WHERE p.gemini_embedding_2_embedding IS NOT NULL
          AND p.id >= fn_min_uuidv7(CURRENT_TIMESTAMP - make_interval(days => ${lookbackDays}::int))
          AND p.id != ${postId}
          AND p.created_by_id != ${userId}
        ORDER BY p.gemini_embedding_2_embedding <=> source.embedding
        LIMIT 10 -- Fixed bound (#5983): a bound LIMIT hides the top-k from generic plans, which then sort a pkey range instead of walking HNSW
      ) nearest
      -- distance form: a zero-vector candidate has NaN distance, which never satisfies <=
      WHERE nearest.distance <= 1 - ${getEmbeddingThreshold('spam_similarity')}::float8
      LIMIT 1
    `)
    await transaction.commit()

    const flagged = rows.length > 0
    return {
      signal: 'embeddings_similarity',
      score: flagged ? 1.0 : 0.0,
      flagged,
    }
  } catch (err) {
    // Best-effort: keep the safe default, but surface transaction/settings/query failures.
    onError(err instanceof Error ? err : new Error(String(err)))
    return {
      signal: 'embeddings_similarity',
      score: 0,
      flagged: false,
      details: { skipped: true },
    }
  }
}
