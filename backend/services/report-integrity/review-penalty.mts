import { runWithTransaction, write } from '@data-stores/psql'
import { recordModeratorAction } from '@services/moderator-actions'
import { getPaginationLimits } from '@services/pagination'
import {
  decodeScopedPreciseTimestampCursor,
  parseBoundedIntegerLimit,
  encodeScopedPreciseTimestampCursor,
} from '@modules/pagination'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'
import type { ReportAbusePenalty } from './get-penalties.mts'
import {
  attachReportIntegrityPenaltyLabels,
  type IntegrityPenaltyLabels,
} from './penalty-labels.mts'

type ReportAbusePenaltyReviewDue = ReportAbusePenalty & IntegrityPenaltyLabels

/** One bounded, independently navigable page of due active penalties. */
export async function getReportAbusePenaltyReviewsDue(
  options: { after?: string; limit?: number } = {},
) {
  const limit = parseBoundedIntegerLimit(options.limit, { min: 1, ...getPaginationLimits(25, 25) })
  const scope = 'report-integrity:penalty-reviews:due:asc'
  const after = options.after
    ? decodeScopedPreciseTimestampCursor(options.after, scope, 'Invalid penalty review cursor')
    : undefined
  const query = sql`/* getReportAbusePenaltyReviewsDue */
    WITH due AS MATERIALIZED (
      SELECT id, user_id, reason, source_flag_id, created_by_id, revoked_at, revoked_by_id, reviewed_at, reviewed_by_id, review_due_at, created_at, updated_at,
        to_char(review_due_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_timestamp
      FROM report_abuse_penalties
      WHERE revoked_at IS NULL AND review_due_at <= CURRENT_TIMESTAMP`
  if (after)
    query.append(
      sql` AND (review_due_at, id) > (${after.timestamp}::timestamptz, ${after.id}::uuid)`,
    )
  query.append(sql`
      ORDER BY review_due_at, id LIMIT ${limit + 1}
    )
    SELECT due.id, due.user_id, due.reason, due.source_flag_id, due.created_by_id, due.revoked_at, due.revoked_by_id, due.reviewed_at, due.reviewed_by_id, due.review_due_at, due.created_at, due.updated_at, profile.username AS user_username, CASE WHEN due.user_id IS NULL THEN NULL ELSE profile.id IS NULL END AS user_is_deleted, due.cursor_timestamp
    FROM due LEFT JOIN view_users_public profile ON profile.id = due.user_id
    ORDER BY due.review_due_at, due.id
  `)
  const { rows } = await write<ReportAbusePenaltyReviewDue & { cursor_timestamp: string }>(query)
  const page = rows.slice(0, limit)
  const cursorFor = (row: (typeof page)[number]) =>
    encodeScopedPreciseTimestampCursor(row.cursor_timestamp, row.id, scope)
  const last = page.at(-1)
  return {
    results: await attachReportIntegrityPenaltyLabels(
      page.map(({ cursor_timestamp: _, ...penalty }) => penalty),
      write,
    ),
    page_info: {
      has_next_page: rows.length > limit,
      start_cursor: page[0] ? cursorFor(page[0]) : null,
      end_cursor: rows.length > limit && last ? cursorFor(last) : null,
    },
  }
}

/** Confirm that an active penalty remains warranted, scheduling its next annual review. */
export async function reviewReportAbusePenalty(
  penaltyId: string,
  reviewedById: string,
): Promise<ReportAbusePenalty & IntegrityPenaltyLabels> {
  return runWithTransaction(undefined, async query => {
    // Keep the deadline intact until RETURNING captures the value this confirmation replaces.
    const { rows: dueRows } = await query<{ review_due_at: Date }>(sql`
      /* reviewReportAbusePenalty.confirm */
      UPDATE report_abuse_penalties
      SET reviewed_at = CURRENT_TIMESTAMP, reviewed_by_id = ${reviewedById}
      WHERE id = ${penaltyId} AND revoked_at IS NULL
        AND review_due_at <= CURRENT_TIMESTAMP
      RETURNING review_due_at
    `)
    const due = dueRows[0]
    if (!due) throw createHttpError(404, 'Active report abuse penalty not found')

    const { rows } = await query<ReportAbusePenalty>(sql`/* reviewReportAbusePenalty */
      UPDATE report_abuse_penalties
      SET review_due_at = CURRENT_TIMESTAMP + interval '12 months'
      WHERE id = ${penaltyId} AND revoked_at IS NULL
        AND review_due_at <= CURRENT_TIMESTAMP
      RETURNING id, user_id, reason, source_flag_id, created_by_id, revoked_at,
        revoked_by_id, reviewed_at, reviewed_by_id, review_due_at, created_at, updated_at
    `)
    const penalty = rows[0]
    if (!penalty) throw createHttpError(404, 'Active report abuse penalty not found')
    await recordModeratorAction(
      reviewedById,
      {
        actionType: 'report_integrity_penalty_review',
        reportAbusePenaltyId: penaltyId,
        targetUserId: penalty.user_id,
        metadata: {
          before: { review_due_at: due.review_due_at.toISOString() },
          after: { review_due_at: penalty.review_due_at.toISOString() },
        },
      },
      { query },
    )
    const [labelledPenalty] = await attachReportIntegrityPenaltyLabels([penalty], query)
    return labelledPenalty!
  })
}
