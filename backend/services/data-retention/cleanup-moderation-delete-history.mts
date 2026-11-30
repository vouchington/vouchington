import type { QueryExecutor } from '@data-stores/psql/types'
import { lockRetentionPreservationAccounts } from '@data-stores/psql/retention-preservation-lock'
import { getMinUuidv7ForDate } from '@modules/utils'
import sql from 'sql-template-strings'
import { MODERATION_APPEAL_HISTORY_RETENTION_MONTHS } from '@services/moderation-appeals/config'
import type { ModerationHistoryCleanupKind } from './cleanup-moderation-kinds.mts'

/** Delete only terminal records after their window; the candidate IDs come from one bounded keyset page. */
export async function deleteExpiredModerationHistory(
  kind: ModerationHistoryCleanupKind,
  query: QueryExecutor,
  ids: string[],
  now: Date,
): Promise<number> {
  if (ids.length === 0) return 0
  let rowCount: number | null = null
  if (kind === 'reports') {
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:reports */
        DELETE FROM moderation_reports report
        WHERE report.id = ANY(${ids}::uuid[])
          AND report.reviewed_at < ${now}::timestamptz - interval '24 months'
          AND NOT EXISTS (
            SELECT 1 FROM conversations conversation
            WHERE conversation.moderation_report_id = report.id
              AND conversation.channel_type = 'mod_internal'
              AND conversation.resolved_at IS NULL AND conversation.deleted_at IS NULL
          )
      `))
  } else if (kind === 'cases') {
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:cases */
        DELETE FROM moderation_cases moderation_case
        WHERE moderation_case.id = ANY(${ids}::uuid[])
          AND moderation_case.resolved_at < ${now}::timestamptz - interval '24 months'
          AND NOT EXISTS (SELECT 1 FROM moderation_reports report WHERE report.case_id = moderation_case.id)
          AND NOT EXISTS (SELECT 1 FROM moderation_appeals appeal WHERE appeal.case_id = moderation_case.id)
          AND NOT EXISTS (SELECT 1 FROM user_warnings warning WHERE warning.case_id = moderation_case.id)
          AND NOT EXISTS (SELECT 1 FROM community_bans ban WHERE ban.case_id = moderation_case.id)
          AND NOT EXISTS (SELECT 1 FROM moderation_report_judgements judgement WHERE judgement.case_id = moderation_case.id)
      `))
  } else if (kind === 'appeals') {
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:appeals */
        DELETE FROM moderation_appeals appeal
        WHERE appeal.id = ANY(${ids}::uuid[])
          AND appeal.resolved_at < ${now}::timestamptz - make_interval(months => ${MODERATION_APPEAL_HISTORY_RETENTION_MONTHS})
          -- A long-resolved appeal may have only recently received its public response.
          AND appeal.sent_at < ${now}::timestamptz - make_interval(months => ${MODERATION_APPEAL_HISTORY_RETENTION_MONTHS})
      `))
  } else if (kind === 'disputes') {
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:disputes */
        DELETE FROM review_disputes dispute
        WHERE dispute.id = ANY(${ids}::uuid[])
          AND dispute.resolved_at < ${now}::timestamptz - interval '24 months'
          AND NOT EXISTS (
            -- no-mistakes-disable-next-line postgres-required-predicates: no audit partition may be omitted from the parent-cascade guard
            SELECT 1 FROM review_dispute_lifecycle_changes change
            WHERE change.review_dispute_id = dispute.id LIMIT 1
          )
      `))
  } else if (kind === 'actions') {
    await lockRetentionPreservationAccounts(
      query,
      sql`
      SELECT target_user_id FROM moderator_actions
      WHERE id = ANY(${ids}::uuid[])
        AND action_type IN ('report_integrity_penalty_review', 'vote_integrity_penalty_review')
    `,
    )
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:actions */
        DELETE FROM moderator_actions action
        WHERE action.id = ANY(${ids}::uuid[])
          AND (
            ((action.scheduled_job_key IS NOT NULL OR action.backfill_key IS NOT NULL OR action.queue_name IS NOT NULL)
              AND action.id < ${systemActionUpperId(now)}::uuid)
            OR (action.action_type IN ('report_integrity_penalty_review', 'vote_integrity_penalty_review')
              AND action.id < fn_min_uuidv7(${now}::timestamptz - interval '6 years')
              AND NOT EXISTS (
                SELECT 1 FROM user_legal_preservation_holds preservation_hold
                WHERE preservation_hold.account_user_id = action.target_user_id
                  AND preservation_hold.released_at IS NULL
              ))
            OR (action.action_type NOT IN ('report_integrity_penalty_review', 'vote_integrity_penalty_review')
              AND action.id < fn_min_uuidv7(${now}::timestamptz - interval '24 months'))
          )
      `))
  } else if (kind === 'training_feedbacks') {
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:trainingFeedbacks */
        DELETE FROM moderation_training_feedbacks feedback
        WHERE feedback.id = ANY(${ids}::uuid[])
          AND feedback.id < ${sixMonthUpperId(now)}::uuid
          AND NOT (
            feedback.label IS NOT DISTINCT FROM 'false_positive'
            AND COALESCE((
              SELECT
                post.in_review_at IS NOT NULL
                OR post.rejected_at IS NOT NULL
                OR COALESCE((
                  SELECT TRUE FROM community_post_reviews review
                  WHERE review.post_id = post.id
                    AND review.automod_action = 'unpublish'
                    AND review.automod_flagged_at IS NOT NULL
                  LIMIT 1
                ), FALSE)
              FROM posts post
              WHERE post.id = feedback.post_id
                AND post.deleted_at IS NULL
            ), FALSE)
          )
      `))
  } else if (kind === 'judgements') {
    await lockRetentionPreservationAccounts(
      query,
      sql`
      SELECT reported_user_id FROM moderation_report_judgements
      WHERE id = ANY(${ids}::uuid[])
      UNION ALL
      SELECT post.created_by_id FROM moderation_report_judgements judgement
      JOIN posts post ON post.id = judgement.post_id
      WHERE judgement.id = ANY(${ids}::uuid[])
    `,
    )
    ;({ rowCount } = await query(sql`/* deleteExpiredModerationHistory:judgements */
        DELETE FROM moderation_report_judgements judgement
        WHERE judgement.id = ANY(${ids}::uuid[])
          AND judgement.dispatched_at IS NOT NULL
          AND judgement.dispatched_at < ${now}::timestamptz - interval '6 years'
          AND NOT EXISTS (
            SELECT 1 FROM user_legal_preservation_holds preservation_hold
            WHERE preservation_hold.account_user_id = judgement.reported_user_id
              AND preservation_hold.released_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM posts judged_post
            JOIN user_legal_preservation_holds preservation_hold
              ON preservation_hold.account_user_id = judged_post.created_by_id
              AND preservation_hold.released_at IS NULL
            WHERE judged_post.id = judgement.post_id
          )
          AND (
            (judgement.post_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM moderation_report_judgements newer
              WHERE newer.post_id = judgement.post_id AND newer.id > judgement.id
                AND newer.dispatched_at IS NOT NULL
            ))
            OR (judgement.reported_user_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM moderation_report_judgements newer
              WHERE newer.reported_user_id = judgement.reported_user_id AND newer.id > judgement.id
                AND newer.dispatched_at IS NOT NULL
            ))
            OR (judgement.hostname_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM moderation_report_judgements newer
              WHERE newer.hostname_id = judgement.hostname_id AND newer.id > judgement.id
                AND newer.dispatched_at IS NOT NULL
            ))
            OR (judgement.rss_feed_item_id IS NOT NULL AND EXISTS (
              SELECT 1 FROM moderation_report_judgements newer
              WHERE newer.rss_feed_item_id = judgement.rss_feed_item_id AND newer.id > judgement.id
                AND newer.dispatched_at IS NOT NULL
            ))
          )
      `))
  }
  return rowCount ?? 0
}

function daysBefore(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1_000)
}

function systemActionUpperId(now: Date): string {
  return getMinUuidv7ForDate(daysBefore(now, 90))
}

function sixMonthUpperId(now: Date): string {
  return getMinUuidv7ForDate(daysBefore(now, 180))
}
