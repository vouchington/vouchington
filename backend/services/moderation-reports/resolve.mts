import { runInOwnedTransaction, lockModerationCases } from './resolve-transactions.mts'
import { withTransactionOptions, write, type QueryOptions } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import {
  createModerationReportReviewedNotification,
  createModerationReportReviewedNotifications,
} from '@services/notifications'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import {
  type ModerationReport,
  type ModerationReportEntityType,
  reportEntityFkColumn,
} from './config.mts'
import { recordModeratorAction, recordModeratorActions } from '@services/moderator-actions'
import {
  recordModerationTrainingFeedback,
  type ModerationTrainingEvidence,
} from '@services/moderation-training'
import { maybeResolveCase, maybeResolveCases } from '@services/moderation-cases'
import { getModerationSystemUserId } from '@services/users/system-users'
import { enqueueReportResolutionNotificationsBestEffort } from './enqueue-report-resolution-notifications.mts'
import { assertNotModeratorsOwnContent, getReportResolutionContext } from './resolution-context.mts'
import { ownsReportResolutionTransaction } from './transaction-ownership.mts'
export { getReportResolutionContext } from './resolution-context.mts'
type ReportResolutionScope = {
  trainingEvidence: ModerationTrainingEvidence
  communityId?: string
  restrictedActorId?: string | null
  resolvedById: string | null
  status: 'reviewed' | 'dismissed' | 'actioned'
}
export async function resolveModerationReport(
  reportId: string,
  options: ReportResolutionScope,
  queryOptions?: QueryOptions,
): Promise<ModerationReport> {
  const shouldEnqueueNotifications = await ownsReportResolutionTransaction(queryOptions)
  const run = async (query: TransactionQuery) => {
    const context = await getReportResolutionContext(reportId, options.communityId, { query })
    assert(context, 404, 'Report not found')
    if (options.communityId) assert(context.is_in_community_scope, 403, 'Forbidden')
    assertNotModeratorsOwnContent(context, options.restrictedActorId)
    assert(context.status === 'pending', 409, 'Report is already resolved')
    // Keep case writers ahead of report/cluster writes, matching report FK checks.
    await lockModerationCases([context.case_id], query)
    const { rows } = await write<ModerationReport>(
      sql`/* resolveModerationReport */
          WITH updated AS (
            UPDATE moderation_reports
            SET reviewed_at = CURRENT_TIMESTAMP,
                resolution_action = ${options.status},
                resolved_by_id = ${options.resolvedById}
            WHERE id = ${reportId} AND reviewed_at IS NULL
              AND (reason::text <> 'proof' OR ${options.trainingEvidence === 'staff_or_user' && !options.restrictedActorId})
            RETURNING
              id, case_id, created_at, reviewed_at, reporter_user_id,
              post_id, reported_user_id, hostname_id, rss_feed_item_id,
              reason, note, resolution_action, resolved_by_id
          )
          SELECT
            u.id,
            u.case_id,
            u.created_at,
            u.reviewed_at,
            u.reporter_user_id,
            reporter_profile.username AS reporter_username,
            reporter_profile.verified_display_name AS reporter_display_name,
            u.reason,
            u.note,
            u.resolution_action::text AS status,
            u.resolved_by_id,
            resolver_profile.username AS resolver_username,
            resolver_profile.verified_display_name AS resolver_display_name,
            CASE
              WHEN u.post_id IS NOT NULL AND p.post_type = 'comment' THEN 'comment'
              WHEN u.post_id IS NOT NULL THEN 'post'
              WHEN u.reported_user_id IS NOT NULL THEN 'user'
              WHEN u.hostname_id IS NOT NULL THEN 'url_hostname'
              WHEN u.rss_feed_item_id IS NOT NULL THEN 'rss_feed_item'
            END::moderation_report_entity_types AS entity_type,
            COALESCE(u.post_id, u.reported_user_id, u.hostname_id, u.rss_feed_item_id) AS entity_id
          FROM updated u
          LEFT JOIN posts p ON u.post_id IS NOT NULL AND p.id = u.post_id
          LEFT JOIN view_users_public reporter_profile ON reporter_profile.id = u.reporter_user_id
          LEFT JOIN view_users_public resolver_profile ON resolver_profile.id = u.resolved_by_id
        `,
      { query },
    )
    const report = rows[0]
    assert(report, 409, 'Report is already resolved')
    // ast-grep-ignore: no-three-sequential-awaits -- all three statements share one transaction client query and must run sequentially
    const notifications = await createModerationReportReviewedNotification(report.id, { query })
    await maybeResolveCase(report.case_id, options.resolvedById, { query })
    await recordModerationTrainingFeedback(
      {
        trainingEvidence: options.trainingEvidence,
        sourceType: 'moderation_report',
        eventType: 'report_resolved',
        label: options.status === 'dismissed' ? 'rejected' : 'accepted',
        humanAction: `report_${options.status}`,
        actorUserId: options.resolvedById,
        communityId: options.communityId ?? context.derived_community_id ?? null,
        postId: context.target_post_id,
        moderationReportId: report.id,
        metadata: {
          entity_type: report.entity_type,
          entity_id: report.entity_id,
          report_reason: report.reason,
        },
      },
      { query },
    )
    if (options.resolvedById) {
      await recordModeratorAction(
        options.resolvedById,
        {
          actionType: options.status === 'dismissed' ? 'dismiss_report' : 'resolve_report',
          communityId: options.communityId ?? context.derived_community_id ?? null,
          reportId,
        },
        { query },
      )
    }
    return { report, notifications }
  }
  const { report, notifications } =
    queryOptions?.query || queryOptions?.client
      ? await withTransactionOptions(queryOptions, run)
      : await runInOwnedTransaction(run)
  if (shouldEnqueueNotifications) enqueueReportResolutionNotificationsBestEffort(notifications)
  return report
}
export async function dismissPendingReportsForDeletedEntity(
  entityType: ModerationReportEntityType,
  entityId: string,
  queryOptions?: QueryOptions,
): Promise<number> {
  const [shouldEnqueueNotifications, moderationSystemUserId] = await Promise.all([
    ownsReportResolutionTransaction(queryOptions),
    getModerationSystemUserId(),
  ])
  const run = async (query: TransactionQuery) => {
    const fkColumn = reportEntityFkColumn(entityType)
    const caseQuery = sql`/* dismissPendingReportsForDeletedEntity:cases */
      SELECT moderation_case.id FROM moderation_cases moderation_case WHERE `
    caseQuery.append(`moderation_case.${fkColumn}`)
    caseQuery.append(sql` = ${entityId}::uuid AND EXISTS (
      SELECT 1 FROM moderation_reports report
      WHERE report.case_id = moderation_case.id AND report.reviewed_at IS NULL
    ) ORDER BY moderation_case.id`)
    const { rows: candidates } = await write<{ id: string }>(caseQuery, { query })
    const caseIds = candidates.map(row => row.id)
    if (caseIds.length === 0) return { count: 0, notifications: [] }
    await lockModerationCases(caseIds, query)
    const updateQuery = sql`/* dismissPendingReportsForDeletedEntity */
      WITH updated AS (
        UPDATE moderation_reports
        SET reviewed_at = CURRENT_TIMESTAMP,
            resolution_action = 'dismissed',
            resolved_by_id = ${moderationSystemUserId}
        WHERE `
    updateQuery.append(fkColumn)
    updateQuery.append(sql` = ${entityId}::uuid AND reviewed_at IS NULL
          AND case_id = ANY(${caseIds}::uuid[])
        RETURNING id, case_id, post_id
      )
      SELECT u.id, u.case_id, p.community_id AS post_or_comment_community_id
      FROM updated u
      LEFT JOIN posts p ON p.id = u.post_id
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
    await maybeResolveCases(caseIds, moderationSystemUserId, { query })
    await recordModeratorActions(
      moderationSystemUserId,
      rows.map(row => ({
        actionType: 'dismiss_report',
        communityId: row.post_or_comment_community_id,
        reportId: row.id,
      })),
      { query },
    )
    return { count: rows.length, notifications }
  }
  const { count, notifications } =
    queryOptions?.query || queryOptions?.client
      ? await withTransactionOptions(queryOptions, run)
      : await runInOwnedTransaction(run)
  if (shouldEnqueueNotifications) enqueueReportResolutionNotificationsBestEffort(notifications)
  return count
}
