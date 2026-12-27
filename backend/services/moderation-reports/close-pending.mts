import { registerPostCommitAction, write, type TransactionQuery } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { createModerationReportReviewedNotifications } from '@services/notifications/create-moderation-report-reviewed-notification'
import { recordModeratorActions } from '@services/moderator-actions'
import { maybeResolveCases } from '@services/moderation-cases'
import { lockModerationCases } from './resolve-transactions.mts'
import { type ModerationReportEntityType, reportEntityFkColumn } from './config.mts'
import { enqueueReportResolutionNotificationsBestEffort } from './enqueue-report-resolution-notifications.mts'

export async function actionPendingPostReports(
  query: TransactionQuery,
  postId: string,
  moderatorId: string,
  scope: 'community' | 'deletion',
) {
  const { notifications } = await closePendingReports(
    query,
    'post',
    postId,
    moderatorId,
    'actioned',
    scope,
  )
  if (notifications.length)
    registerPostCommitAction(query, async () => {
      enqueueReportResolutionNotificationsBestEffort(notifications)
    })
}

export async function closePendingReports(
  query: TransactionQuery,
  entityType: ModerationReportEntityType,
  entityId: string,
  resolverId: string,
  status: 'actioned' | 'dismissed',
  scope: 'community' | 'deletion',
) {
  // An appeal can restore the publication. Only site staff decide outstanding proof requests.
  const includeProof = scope === 'deletion'
  const fkColumn = reportEntityFkColumn(entityType)
  const caseQuery = sql`/* dismissPendingReportsForDeletedEntity:cases */
      SELECT moderation_case.id FROM moderation_cases moderation_case WHERE `
  caseQuery.append(`moderation_case.${fkColumn}`)
  caseQuery.append(sql` = ${entityId}::uuid AND EXISTS (
      SELECT 1 FROM moderation_reports report
      WHERE report.case_id = moderation_case.id AND report.reviewed_at IS NULL
        AND (${includeProof} OR report.reason <> 'proof')
    ) ORDER BY moderation_case.id`)
  const { rows: candidates } = await write<{ id: string }>(caseQuery, { query })
  const caseIds = candidates.map(row => row.id)
  if (caseIds.length === 0) return { count: 0, notifications: [] }
  await lockModerationCases(caseIds, query)
  // Only the writer that closes a pending report gets its row back for training.
  const updateQuery = sql`/* dismissPendingReportsForDeletedEntity */
      WITH updated AS (
        UPDATE moderation_reports
        SET reviewed_at = CURRENT_TIMESTAMP,
            resolution_action = ${status},
            resolved_by_id = ${resolverId}
        WHERE `
  updateQuery.append(fkColumn)
  updateQuery.append(sql` = ${entityId}::uuid AND reviewed_at IS NULL
          AND (${includeProof} OR reason <> 'proof')
          AND case_id = ANY(${caseIds}::uuid[])
        RETURNING id, case_id, post_id, reason, resolution_action, resolved_by_id
      ), resolved AS (
        SELECT u.*, p.community_id, p.post_type
        FROM updated u LEFT JOIN posts p ON p.id = u.post_id
      ), feedback AS (
        INSERT INTO moderation_training_feedbacks (
          source_type, event_type, label, human_action, actor_user_id, community_id,
          post_id, moderation_report_id, metadata
        )
        SELECT 'moderation_report', 'report_resolved', 'accepted', 'report_actioned',
          resolved_by_id, community_id, post_id, id,
          jsonb_build_object('entity_type', CASE WHEN post_type = 'comment' THEN 'comment' ELSE 'post' END,
            'entity_id', post_id, 'report_reason', reason)
        FROM resolved WHERE resolution_action = 'actioned'
      )
      SELECT id, case_id, community_id AS post_or_comment_community_id FROM resolved
    `)
  const { rows } = await write<{
    id: string
    case_id: string
    post_or_comment_community_id: string | null
  }>(updateQuery, { query })
  // ast-grep-ignore: no-three-sequential-awaits -- all three statements share one transaction client query and must run sequentially
  const notifications = await createModerationReportReviewedNotifications(
    rows.map(row => row.id),
    { query },
  )
  await maybeResolveCases(caseIds, resolverId, { query })
  if (status === 'dismissed')
    await recordModeratorActions(
      resolverId,
      rows.map(row => ({
        actionType: 'dismiss_report',
        communityId: row.post_or_comment_community_id,
        reportId: row.id,
      })),
      { query },
    )
  return { count: rows.length, notifications }
}
