import { read, type QueryOptions } from '@data-stores/psql'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import type { BanHistoryMatch } from '@queues/background/enqueues/moderation-signals-jobs'
import sql from 'sql-template-strings'
import { BAN_EVASION_BAN_LOOKBACK_DAYS } from './config.mts'

export async function isBanHistoryMatchCurrent(
  communityId: string,
  candidateUserId: string,
  match: BanHistoryMatch & { score?: number },
  options: QueryOptions,
): Promise<boolean> {
  const cutoff = getMaxUuidv7ForDate(
    new Date(Date.now() - BAN_EVASION_BAN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000),
  )
  const { rows } = await read<{ similarity: number | null; hash_match: boolean | null }>(
    sql`
    /* recheckBanHistoryMatch */
    SELECT NULLIF(1 - (candidate.gemini_embedding_2_embedding <=> source.gemini_embedding_2_embedding), 'NaN'::double precision) AS similarity,
           candidate.llm_moderation_content_sha256 = source.llm_moderation_content_sha256 AS hash_match
    FROM community_bans ban
    JOIN posts source ON source.id = ${match.sourcePostId} AND source.created_by_id = ban.user_id
    JOIN posts candidate ON candidate.id = ${match.candidatePostId}
    WHERE ban.id = ${match.banId} AND ban.id > ${cutoff}::uuid
      AND ban.user_id = ${match.sourceUserId} AND ban.community_id = ${communityId}
      AND ban.lifted_at IS NULL AND (ban.expires_at IS NULL OR ban.expires_at > NOW())
      AND source.community_id = ${communityId} AND source.deleted_at IS NULL
      AND candidate.created_by_id = ${candidateUserId}
      AND candidate.community_id = ${communityId} AND candidate.deleted_at IS NULL
    LIMIT 1
  `,
    options,
  )
  const row = rows[0]
  if (!row) return false
  return match.score !== undefined ? row.similarity === match.score : row.hash_match === true
}
