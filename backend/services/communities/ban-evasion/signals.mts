import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import onError from '@modules/on-error'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import {
  BAN_EVASION_BAN_LOOKBACK_DAYS,
  BAN_EVASION_EMBEDDING_SIMILARITY_THRESHOLD,
} from './config.mts'
import type { BanEvasionSignalResult } from './types.mts'

function getBanLookbackId(): string {
  return getMaxUuidv7ForDate(
    new Date(Date.now() - BAN_EVASION_BAN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000),
  )
}

export async function checkEmbeddingSimilarityToBannedPosts(
  communityId: string,
  candidateUserId: string,
  triggeringPostId?: string,
  options: QueryOptions = {},
): Promise<BanEvasionSignalResult> {
  try {
    // Copy each full vector once so pairwise comparisons do not repeatedly fetch TOAST values.
    const query = sql`
      /* checkEmbeddingSimilarityToBannedPosts */
      WITH active_banned_users AS MATERIALIZED (
        SELECT DISTINCT user_id
        FROM community_bans
        WHERE community_id = ${communityId}
          AND lifted_at IS NULL
          AND (expires_at IS NULL OR expires_at > NOW())
          AND id > ${getBanLookbackId()}::uuid
      ), candidate_embeddings AS MATERIALIZED (
        SELECT gemini_embedding_2_embedding::vector::halfvec AS embedding
        -- no-mistakes-disable-next-line postgres-required-predicates: candidate posts can be attached to a community after creation, so community ID does not bound their history
        FROM posts
        WHERE created_by_id = ${candidateUserId}
          AND gemini_embedding_2_embedding IS NOT NULL
          AND deleted_at IS NULL
          AND community_id = ${communityId}`
    if (triggeringPostId) {
      query.append(sql` AND id = ${triggeringPostId}`)
    }
    query.append(
      sql`
      ), banned_embeddings AS MATERIALIZED (
        SELECT active_banned_users.user_id AS source_user_id, banned_posts.embedding
        FROM active_banned_users
        CROSS JOIN LATERAL (
          SELECT gemini_embedding_2_embedding::vector::halfvec AS embedding
          -- no-mistakes-disable-next-line postgres-required-predicates: banned posts may predate both their ban and later community attachment
          FROM posts
          WHERE created_by_id = active_banned_users.user_id
            AND community_id = ${communityId}
            AND gemini_embedding_2_embedding IS NOT NULL
            AND deleted_at IS NULL
          -- Keep each history lookup scoped to a banned author in generic plans.
          OFFSET 0
        ) banned_posts
      )
      SELECT source_user_id, MAX(1 - (candidate_embeddings.embedding <=> banned_embeddings.embedding)) AS similarity
      FROM candidate_embeddings
      CROSS JOIN banned_embeddings
      GROUP BY source_user_id
      ORDER BY similarity DESC
      LIMIT 1
    `,
    )
    const { rows } = await read<{ source_user_id: string; similarity: number }>(query, options)

    if (rows.length === 0 || rows[0]!.similarity < BAN_EVASION_EMBEDDING_SIMILARITY_THRESHOLD) {
      return { matched: false, score: 0 }
    }

    return {
      matched: true,
      score: rows[0]!.similarity,
      sourceUserId: rows[0]!.source_user_id,
    }
  } catch (err) {
    // pgvector or embedding column may be unavailable — log and treat as no match so
    // the other two signals can still contribute to the combined score.
    onError(err instanceof Error ? err : new Error(String(err)))
    return { matched: false, score: 0 }
  }
}

export async function checkContentHashMatchToBannedPosts(
  communityId: string,
  candidateUserId: string,
  triggeringPostId?: string,
  options: QueryOptions = {},
): Promise<BanEvasionSignalResult> {
  const query = sql`
    /* checkContentHashMatchToBannedPosts */
    SELECT banned_posts.created_by_id AS source_user_id
    -- no-mistakes-disable-next-line postgres-required-predicates: candidate posts can be attached to a community after creation, so community ID does not bound their history
    FROM posts candidate_posts
    JOIN community_bans cb
      ON cb.community_id = ${communityId}
      AND cb.lifted_at IS NULL
      AND (cb.expires_at IS NULL OR cb.expires_at > NOW())
      AND cb.id > ${getBanLookbackId()}::uuid
    -- no-mistakes-disable-next-line postgres-required-predicates: banned posts may predate both their ban and later community attachment
    JOIN posts banned_posts
      ON banned_posts.created_by_id = cb.user_id
      AND banned_posts.community_id = ${communityId}
      AND banned_posts.llm_moderation_content_sha256 IS NOT NULL
      AND banned_posts.llm_moderation_content_sha256 = candidate_posts.llm_moderation_content_sha256
      AND banned_posts.deleted_at IS NULL
    WHERE candidate_posts.created_by_id = ${candidateUserId}
      AND candidate_posts.llm_moderation_content_sha256 IS NOT NULL
      AND candidate_posts.deleted_at IS NULL
      AND candidate_posts.community_id = ${communityId}`
  if (triggeringPostId) {
    query.append(sql` AND candidate_posts.id = ${triggeringPostId}`)
  }
  query.append(
    sql`
    LIMIT 1
  `,
  )
  const { rows } = await read<{ source_user_id: string }>(query, options)

  if (rows.length === 0) {
    return { matched: false, score: 0 }
  }

  return {
    matched: true,
    score: 1.0,
    sourceUserId: rows[0]!.source_user_id,
  }
}

export async function checkReferralLinksToBannedPosts(
  communityId: string,
  candidateUserId: string,
  options: QueryOptions = {},
): Promise<BanEvasionSignalResult> {
  // Check if the candidate user shares referral program links with banned community members
  const { rows } = await read<{ source_user_id: string }>(
    sql`
    /* checkReferralLinksToBannedPosts */
    SELECT DISTINCT cb.user_id AS source_user_id
    FROM community_bans cb
    JOIN user_referral_program_links candidate_links
      ON candidate_links.user_id = ${candidateUserId}
      AND candidate_links.activated_at IS NOT NULL
      AND candidate_links.deactivated_at IS NULL
      AND candidate_links.deleted_at IS NULL
    JOIN user_referral_program_links banned_links
      ON banned_links.user_id = cb.user_id
      AND banned_links.referral_program_topic_id = candidate_links.referral_program_topic_id
      AND banned_links.url_id = candidate_links.url_id
      AND banned_links.activated_at IS NOT NULL
      AND banned_links.deactivated_at IS NULL
      AND banned_links.deleted_at IS NULL
    WHERE cb.community_id = ${communityId}
      AND cb.lifted_at IS NULL
      AND (cb.expires_at IS NULL OR cb.expires_at > NOW())
      AND cb.id > ${getBanLookbackId()}::uuid
    LIMIT 1
  `,
    options,
  )

  if (rows.length === 0) {
    return { matched: false, score: 0 }
  }

  return {
    matched: true,
    score: 1.0,
    sourceUserId: rows[0]!.source_user_id,
  }
}
