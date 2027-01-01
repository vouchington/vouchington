import { read, type QueryOptions } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import type { ModerationReportTargetContent } from '@services/moderation-reports/target-metadata'
import type { ModerationReportStatus } from '@services/moderation-reports/config'
import type { PendingModerationReport } from '@services/moderation-reports/get'
import { applyDeletedTargetLabel } from '@services/moderation-reports/redaction'
import { attachJudgements } from '@services/moderation-reports/judgement-attach'
import { attachPostModerationContext } from '@services/moderation-reports/post-moderation-context-attach'
import { decodeCommunityModerationQueueCursor } from './moderation-queue-cursor.mts'
import { buildCommunityReportQueueQuery } from './moderation-queue-report-sql.mts'
import { buildCommunityReviewQueueQuery } from './moderation-queue-review-sql.mts'
import type { CommunityAutomodHold } from './automod-hold.mts'
export { encodeCommunityModerationQueueCursor } from './moderation-queue-cursor.mts'

export type CommunityModerationQueueSource = 'report' | 'community_review'

type CommunityQueueEntryFields = {
  /** Kept explicit so API-contract extraction retains the JSON object rather than its SQL origin. */
  target_content: ModerationReportTargetContent | null
  /** True for private/followers-only targets; the route masks these for member-tier viewers. */
  target_is_restricted: boolean
  /** True when the target post was submitted anonymously; `target_user_id` is then visible only
   * to administrators and the author. */
  target_is_anonymous: boolean
  /** Why automod held a post waiting for approval; null for every other entry. */
  automod_hold: CommunityAutomodHold | null
  /** The post version a waiting entry shows, sent back to approve it; null for every other entry. */
  review_version: string | null
  rejection_reason_visible: boolean
  /** Where a waiting link post points, read with `review_version`; null for every other entry. */
  link_url: string | null
}

export type CommunityModerationQueueEntry =
  | (Omit<PendingModerationReport, 'case_id' | 'is_system_generated'> &
      CommunityQueueEntryFields & { queue_source: 'report' })
  | (Omit<
      PendingModerationReport,
      'case_id' | 'reason' | 'reporter_user_id' | 'is_system_generated' | 'entity_type'
    > &
      CommunityQueueEntryFields & {
        entity_type: 'post'
        queue_source: 'community_review'
        reason: null
        reporter_user_id: null
      })

export type SearchCommunityModerationQueueOptions = QueryOptions & {
  status?: ModerationReportStatus
  limit?: number
  after?: string | null
  /** Return only this queue source; every permitted source when omitted. */
  source?: CommunityModerationQueueSource
  /**
   * Whether to include the moderator-only source: pre-publication `community_post_reviews`
   * rows (unpublished post titles/paths).
   */
  includeModeratorSources?: boolean
  /** Viewer tier for post_moderation_context: moderators get full context; members get coarse. */
  viewerTier?: 'moderator' | 'member'
  /** Drops reports about this user's own content (the community owner viewing the queue). */
  excludeReportAuthorUserId?: string | null
}

export type CommunityModerationQueueResult = {
  entries: CommunityModerationQueueEntry[]
  hasNextPage: boolean
}

/**
 * Returns a UNION of community moderation reports and pending `community_post_reviews` rows,
 * ordered by created_at DESC: when a report was filed, or when a review last entered the approval
 * queue. Member-tier viewers receive a redacted result set.
 */
export async function searchCommunityModerationQueue(
  communityId: string,
  options: SearchCommunityModerationQueueOptions,
): Promise<CommunityModerationQueueResult> {
  const {
    status = 'pending',
    limit: rawLimit = 50,
    after,
    source,
    includeModeratorSources = true,
    viewerTier = 'moderator',
    excludeReportAuthorUserId = null,
  } = options
  const limit = Math.min(Math.max(Math.floor(rawLimit), 1), 100)

  const page = {
    after: after ? decodeCommunityModerationQueueCursor(after) : null,
    limit: limit + 1,
  }

  const wants = (candidate: CommunityModerationQueueSource) =>
    source === undefined || source === candidate
  const parts: SQLStatement[] = []
  if (wants('report'))
    parts.push(
      buildCommunityReportQueueQuery(
        communityId,
        status,
        page,
        excludeReportAuthorUserId,
        viewerTier === 'moderator',
      ),
    )
  // Reviews expose unpublished post titles/paths; moderator only.
  if (includeModeratorSources && wants('community_review')) {
    parts.push(buildCommunityReviewQueueQuery(communityId, page))
  }
  if (parts.length === 0) return { entries: [], hasNextPage: false }

  const unionQuery = sql`/* searchCommunityModerationQueue */
    SELECT * FROM (`
  for (const [index, part] of parts.entries()) {
    if (index > 0) unionQuery.append(sql` UNION ALL `)
    // Each source applies the same cursor and order before its limit. A source row after
    // its first full page cannot displace a row in the merged page.
    unionQuery
      .append(sql`(`)
      .append(part)
      .append(sql`)`)
  }
  unionQuery.append(sql`) combined`)

  unionQuery.append(sql` ORDER BY created_at DESC, id DESC LIMIT ${page.limit}`)

  const { rows } = await read(unionQuery, options)
  const hasNextPage = rows.length > limit
  // Soft-deleted report targets render as "[deleted content]" with no dead links,
  // matching the global queue (applyDeletedTargetLabel preserves the queue_source field).
  const pageRows = hasNextPage
    ? (rows as CommunityModerationQueueEntry[]).slice(0, limit)
    : (rows as CommunityModerationQueueEntry[])
  const labelled = pageRows.map(row => ({
    ...applyDeletedTargetLabel(row),
    target_is_restricted: row.target_is_restricted,
    target_is_anonymous: row.target_is_anonymous,
    automod_hold: row.automod_hold,
    review_version: row.review_version,
    link_url: row.link_url,
  }))
  const contextTier = viewerTier === 'moderator' ? 'staff' : 'public'
  let entries: CommunityModerationQueueEntry[]
  if (options.query || options.client) {
    const withJudgements = await attachJudgements(labelled, options)
    entries = await attachPostModerationContext(withJudgements, contextTier, options)
  } else {
    const [withJudgements, withContext] = await Promise.all([
      attachJudgements(labelled, options),
      attachPostModerationContext(labelled, contextTier, options),
    ])
    entries = labelled.map((entry, index) => ({
      ...entry,
      judgement: withJudgements[index]!.judgement,
      post_moderation_context: withContext[index]!.post_moderation_context,
    }))
  }
  return { entries, hasNextPage }
}
