import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { getMaxUuidv7ForDate } from '@modules/utils/ids'
import { BAN_EVASION_BAN_LOOKBACK_DAYS } from './config.mts'
import type { BanEvasionSignalResult } from './types.mts'

function getBanLookbackId(): string {
  return getMaxUuidv7ForDate(
    new Date(Date.now() - BAN_EVASION_BAN_LOOKBACK_DAYS * 24 * 60 * 60 * 1000),
  )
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
