import { read, type QueryOptions } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { readModerationSummarySourceUpper } from './moderation-summary-rank-upper.mts'
import {
  capModerationSummaryCount,
  startModerationSummarySource,
  type PageStep,
} from './moderation-summary-pages.mts'
import { MODERATION_SUMMARY_EVASION_RANK_MAX } from './moderation-summary-work.mts'
import type { ModerationSummaryScan } from '@queues/background/enqueues/moderation-summary-state'

export async function collectRankReviewPage(
  scan: ModerationSummaryScan,
  size: number,
  countCap: number,
  options: QueryOptions = {},
): Promise<PageStep<ModerationSummaryScan>> {
  const upperId = await readModerationSummarySourceUpper(scan, 'reviews', options)
  const { rows } = await read<{
    post_id: string
    is_live: boolean
    escalated_at: Date | null
  }>(
    sql`/* collectModerationSummaryReviewPage */
      SELECT review.post_id,review.escalated_at,
        (SELECT post.deleted_at IS NULL FROM posts post WHERE post.id=review.post_id) AS is_live
      FROM community_post_reviews review WHERE review.community_id=${scan.communityId}
        AND review.approved_at IS NULL AND review.rejected_at IS NULL AND review.unpublished_at IS NULL
        AND (review.community_id,review.post_id)>(${scan.communityId},${scan.afterId})
        AND (review.community_id,review.post_id)<=(${scan.communityId},${upperId})
      ORDER BY review.community_id,review.post_id LIMIT ${size}`,
    options,
  )
  let { pending_post_reviews: pending, escalated_items: escalated } = scan.metrics
  let afterId = scan.afterId
  for (const row of rows) {
    afterId = row.post_id
    if (!row.is_live) continue
    pending = capModerationSummaryCount(pending, countCap)
    if (row.escalated_at) escalated = capModerationSummaryCount(escalated, countCap)
  }
  const state = {
    ...scan,
    afterId,
    sourceUpperId: upperId,
    metrics: { ...scan.metrics, pending_post_reviews: pending, escalated_items: escalated },
  }
  return rows.length < size || (pending === countCap && escalated === countCap)
    ? { state: startModerationSummarySource(state), next: 'applications' }
    : { state, next: null }
}

export async function collectRankApplicationPage(
  scan: ModerationSummaryScan,
  size: number,
  countCap: number,
  options: QueryOptions = {},
): Promise<PageStep<ModerationSummaryScan>> {
  const upperId = await readModerationSummarySourceUpper(scan, 'applications', options)
  const { rows } = await read<{
    id: string
    approved_at: Date | null
    rejected_at: Date | null
  }>(
    `/* collectModerationSummaryApplicationPage */
      SELECT id, approved_at, rejected_at
      FROM community_applications
      WHERE community_id = $1
        AND (community_id, id) > ($1, $2)
        AND (community_id, id) <= ($1, $3)
      ORDER BY community_id, id
      LIMIT $4`,
    [scan.communityId, scan.afterId, upperId, size],
    options,
  )
  const pendingRows = rows.filter(row => !row.approved_at && !row.rejected_at).length
  const pending = Math.min(countCap, scan.metrics.pending_applications + pendingRows)
  const state = {
    ...scan,
    afterId: rows.at(-1)?.id ?? scan.afterId,
    sourceUpperId: upperId,
    metrics: { ...scan.metrics, pending_applications: pending },
  }
  return rows.length < size || pending === countCap
    ? { state: startModerationSummarySource(state), next: 'reportPosts' }
    : { state, next: null }
}

export async function collectRankEvaders(
  scan: ModerationSummaryScan,
  options: QueryOptions = {},
): Promise<ModerationSummaryScan> {
  // Every predicate is supplied by the existing suspected-evasion partial index.
  const { rows } = await read<{ count: number }>(
    sql`/* countModerationSummaryEvaders */
      SELECT count(*)::int AS count FROM (SELECT 1 FROM community_members
        WHERE community_id=${scan.communityId} AND removed_at IS NULL AND suspected_ban_evader_at IS NOT NULL
          AND suspected_ban_evader_dismissed_at IS NULL
        ORDER BY suspected_ban_evader_at DESC LIMIT ${MODERATION_SUMMARY_EVASION_RANK_MAX}) counted`,
    options,
  )
  return { ...scan, metrics: { ...scan.metrics, suspected_ban_evaders: rows[0]?.count ?? 0 } }
}
