import { runInOwnedTransaction, lockModerationCases } from './resolve-transactions.mts'
import { withTransactionOptions, write, type QueryOptions } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import { createModerationReportReviewedNotifications } from '@services/notifications'
import sql from 'sql-template-strings'
import { type ModerationReportEntityType, reportEntityFkColumn } from './config.mts'
import { recordModeratorActions } from '@services/moderator-actions'
import { maybeResolveCases } from '@services/moderation-cases'
import { getModerationSystemUserId } from '@services/users/system-users'
import { enqueueReportResolutionNotificationsBestEffort } from './enqueue-report-resolution-notifications.mts'
import { ownsReportResolutionTransaction } from './transaction-ownership.mts'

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
