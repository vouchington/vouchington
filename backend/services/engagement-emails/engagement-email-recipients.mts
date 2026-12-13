import { getUsersWorkLimit } from '@services/users/work-limits'
import { getEngagementEmailsWorkLimit } from './work-limits.mts'
import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type EngagementRecipientRow = {
  id: string
  email_address: string
  username: string | null
  ui_locale: string | null
}

type EngagementRecipientEmailType = 'follow_topics' | 'post_referral_link' | 'follow_news_sources'

function engagementEmailTypeLiteral(emailType: EngagementRecipientEmailType) {
  if (emailType === 'follow_topics') return sql`'follow_topics'`
  if (emailType === 'post_referral_link') return sql`'post_referral_link'`
  return sql`'follow_news_sources'`
}

async function readEngagementRecipients(
  label: string,
  emailType: EngagementRecipientEmailType,
  userIds: readonly string[] | undefined,
  eligibility: ReturnType<typeof sql>,
  dispatchExclusion = sql``,
): Promise<EngagementRecipientRow[]> {
  const claimHours = getUsersWorkLimit('engagement_claim_hours')
  const pageSize = getEngagementEmailsWorkLimit('dispatch_batch_size')
  const kind = engagementEmailTypeLiteral(emailType)
  const candidates = sql`
    SELECT u.id, u.username, u.ui_locale
    FROM users u
    WHERE u.deleted_at IS NULL
      AND u.is_engagement_emails_enabled
      AND u.processing_restricted_at IS NULL
      AND `.append(eligibility)
  if (userIds !== undefined) candidates.append(sql` AND u.id = ANY(${userIds}::uuid[])`)

  const eligible = sql`
    CROSS JOIN LATERAL (
      SELECT email_address FROM user_email_addresses
      WHERE user_id = u.id AND is_primary
      LIMIT 1
    ) address
    WHERE (SELECT TRUE FROM user_suspensions us
           WHERE us.user_id = u.id AND us.lifted_at IS NULL LIMIT 1) IS NOT TRUE`.append(
    dispatchExclusion,
  )

  // NULL claims sort first. Only walk the retry index for places left on this page.
  // Keep the address probe inside each limit so a missing primary never consumes a slot.
  const query = sql`/* `
    .append(label)
    .append(sql` */
    WITH fresh AS MATERIALIZED (
      SELECT u.id, address.email_address, u.username, u.ui_locale, NULL::timestamptz AS claimed_at
      FROM (`)
    .append(candidates)
    // Keep eligibility ahead of suspension and claim probes on a long ineligible prefix.
    .append(sql` ORDER BY u.id OFFSET 0) u`)
    .append(eligible)
    .append(sql`
      AND (SELECT TRUE FROM user_engagement_email_sends s
           WHERE s.user_id = u.id AND s.email_type = `)
    .append(kind)
    .append(sql` LIMIT 1) IS NOT TRUE
      ORDER BY u.id
      LIMIT ${pageSize}
    ), retries AS (
      SELECT u.id, address.email_address, u.username, u.ui_locale, claim.claimed_at
      FROM user_engagement_email_sends claim
      CROSS JOIN LATERAL (`)
    .append(candidates)
    .append(sql` AND u.id = claim.user_id LIMIT 1) u`)
    .append(eligible)
    .append(sql`
      AND claim.email_type = `)
    .append(kind).append(sql`
      AND claim.sent_at IS NULL AND claim.delivery_attempted_at IS NULL
      AND claim.claimed_at < CURRENT_TIMESTAMP - ${claimHours}::integer * INTERVAL '1 hour'
      ORDER BY claim.claimed_at, claim.user_id
      LIMIT (${pageSize} - (SELECT count(*) FROM fresh))
    )
    SELECT id, email_address, username, ui_locale
    FROM (SELECT * FROM fresh UNION ALL SELECT * FROM retries) page
    ORDER BY claimed_at ASC NULLS FIRST, id`)
  const { rows } = await read(query)
  return rows as EngagementRecipientRow[]
}

export async function getFollowTopicsRecipients(
  userIds?: readonly string[],
): Promise<EngagementRecipientRow[]> {
  return readEngagementRecipients(
    'getFollowTopicsRecipients',
    'follow_topics',
    userIds,
    sql`(
      SELECT TRUE
      FROM relation__user__follow__topic r
      WHERE r.subject_id = u.id
        AND r.deleted_at IS NULL
      LIMIT 1
    ) IS NOT TRUE`,
  )
}

export async function getPostReferralLinkRecipients(
  dispatchStartedAt: Date,
  userIds?: readonly string[],
): Promise<EngagementRecipientRow[]> {
  return readEngagementRecipients(
    'getPostReferralLinkRecipients',
    'post_referral_link',
    userIds,
    sql`NOT EXISTS (
      SELECT 1
      FROM user_referral_program_links urpl
      WHERE urpl.user_id = u.id
        AND urpl.deleted_at IS NULL
        AND urpl.activated_at IS NOT NULL
    )`,
    sql` AND (
      SELECT TRUE
      FROM user_engagement_email_sends s
      WHERE s.user_id = u.id
        AND s.email_type = 'follow_topics'
        AND s.claimed_at >= ${dispatchStartedAt}
      LIMIT 1
    ) IS NOT TRUE`,
  )
}

export async function getFollowNewsSourcesRecipients(
  dispatchStartedAt: Date,
  userIds?: readonly string[],
): Promise<EngagementRecipientRow[]> {
  return readEngagementRecipients(
    'getFollowNewsSourcesRecipients',
    'follow_news_sources',
    userIds,
    sql`(
      SELECT TRUE
      FROM relation__user__follow__rss_feed r
      WHERE r.subject_id = u.id
        AND r.deleted_at IS NULL
      LIMIT 1
    ) IS NOT TRUE`,
    sql` AND (
      SELECT TRUE
      FROM user_engagement_email_sends s
      WHERE s.user_id = u.id
        AND s.email_type IN ('follow_topics', 'post_referral_link')
        AND s.claimed_at >= ${dispatchStartedAt}
      LIMIT 1
    ) IS NOT TRUE`,
  )
}
