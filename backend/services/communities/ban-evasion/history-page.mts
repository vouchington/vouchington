import { read, type QueryOptions } from '@data-stores/psql'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import type { BanEmbeddingHistoryCursor } from '@queues/background/enqueues/moderation-signals-jobs'
import sql from 'sql-template-strings'
import { BAN_EVASION_BAN_LOOKBACK_DAYS } from './config.mts'

export const FIRST_UUID = '00000000-0000-0000-0000-000000000000'

type HistoryPage = {
  ban_id: string | null
  source_user_id: string | null
  source_id: string | null
  candidate_after: string | null
  candidate_count: number
  similarity: number | null
  embedding_candidate_id: string | null
  hash_candidate_id: string | null
}

export function startHistory(asOf: Date): BanEmbeddingHistoryCursor {
  return {
    asOf: asOf.toISOString(),
    afterBanId: getMaxUuidv7ForDate(
      new Date(asOf.getTime() - BAN_EVASION_BAN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000),
    ),
  }
}

export async function readBanPostHistoryPage(
  communityId: string,
  candidateUserId: string,
  triggeringPostId: string | undefined,
  limit: number,
  cursor = startHistory(new Date()),
  options: QueryOptions = {},
): Promise<HistoryPage> {
  const through = getMaxUuidv7ForDate(new Date(cursor.asOf))
  const { rows } = await read<HistoryPage>(
    sql`/* readBanPostHistoryPage */
    -- Page by author and UUID before filtering community membership. This uses the author
    -- keyset index even when the community contains many other authors' posts.
    WITH ban AS MATERIALIZED (
      SELECT id, user_id, lifted_at, expires_at
      FROM community_bans
      WHERE community_id = ${communityId}
        AND id > ${cursor.afterBanId}::uuid AND id <= ${through}::uuid
      ORDER BY id
      LIMIT 1
    ), source AS MATERIALIZED (
      SELECT post.id, post.community_id, post.deleted_at, post.embedding, post.content_hash
      FROM ban
      CROSS JOIN LATERAL (
        SELECT p.id, p.community_id, p.deleted_at, p.gemini_embedding_2_embedding::vector::halfvec AS embedding,
               p.llm_moderation_content_sha256 AS content_hash
        FROM posts p
        WHERE p.created_by_id = ban.user_id
          AND p.id > CASE WHEN ban.id = ${cursor.banId ?? null}::uuid THEN ${cursor.afterSourceId ?? FIRST_UUID}::uuid ELSE ${FIRST_UUID}::uuid END
          AND p.id <= ${through}::uuid
          AND (ban.lifted_at IS NULL OR ban.lifted_at > ${cursor.asOf}::timestamptz)
          AND (ban.expires_at IS NULL OR ban.expires_at > ${cursor.asOf}::timestamptz)
        ORDER BY p.id
        LIMIT 1
      ) post
      LIMIT 1
    ), candidate AS MATERIALIZED (
      SELECT p.id, p.community_id, p.deleted_at, p.gemini_embedding_2_embedding AS embedding,
             p.llm_moderation_content_sha256 AS content_hash
      FROM posts p
      WHERE p.created_by_id = ${candidateUserId}
        AND p.id > CASE WHEN (SELECT id FROM source) = ${cursor.sourceId ?? null}::uuid THEN ${cursor.afterCandidateId ?? FIRST_UUID}::uuid ELSE ${FIRST_UUID}::uuid END
        AND p.id >= ${triggeringPostId ?? FIRST_UUID}::uuid
        AND p.id <= ${triggeringPostId ?? through}::uuid
        AND EXISTS (
          SELECT 1 FROM source
          WHERE community_id = ${communityId} AND deleted_at IS NULL
            AND (embedding IS NOT NULL OR content_hash IS NOT NULL)
        )
      ORDER BY p.id
      LIMIT ${limit}
    ), embedding_match AS (
      SELECT candidate.id, NULLIF(1 - (candidate.embedding <=> source.embedding), 'NaN'::double precision) AS similarity
      FROM candidate CROSS JOIN source
      WHERE candidate.community_id = ${communityId} AND candidate.deleted_at IS NULL
      ORDER BY similarity DESC NULLS LAST, candidate.id
      LIMIT 1
    ), hash_match AS (
      SELECT candidate.id
      FROM candidate CROSS JOIN source
      WHERE candidate.community_id = ${communityId} AND candidate.deleted_at IS NULL
        AND candidate.content_hash = source.content_hash
      ORDER BY candidate.id
      LIMIT 1
    )
    SELECT (SELECT id FROM ban) AS ban_id,
           (SELECT user_id FROM ban) AS source_user_id,
           (SELECT id FROM source) AS source_id,
           (SELECT id FROM candidate ORDER BY id DESC LIMIT 1) AS candidate_after,
           (SELECT COUNT(*)::int FROM candidate) AS candidate_count,
           (SELECT similarity FROM embedding_match) AS similarity,
           (SELECT id FROM embedding_match) AS embedding_candidate_id,
           (SELECT id FROM hash_match) AS hash_candidate_id`,
    options,
  )
  return rows[0]!
}
