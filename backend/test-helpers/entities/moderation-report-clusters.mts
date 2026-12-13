import type { ModerationReportEntityType } from '@voucha/types/entities/moderation-case'
import { moderationTarget } from './_moderation-case-support.mts'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export type TestModerationReportCluster = {
  resolution_action: 'reviewed' | 'actioned' | 'dismissed' | null
  first_reported_at: Date
  last_reported_at: Date
}

export async function getTestModerationReportClusters(
  entityType: ModerationReportEntityType,
  entityId: string,
): Promise<TestModerationReportCluster[]> {
  const target = moderationTarget(entityType, entityId)
  const query = sql`/* getTestModerationReportClusters */
    SELECT resolution_action, first_reported_at, last_reported_at
    FROM moderation_report_clusters
    WHERE (post_id = ${target.post} OR reported_user_id = ${target.user}
        OR hostname_id = ${target.hostname} OR rss_feed_item_id = ${target.feedItem})
    ORDER BY resolution_action NULLS FIRST`
  const { rows } = await write<TestModerationReportCluster>(query)
  return rows
}

export async function deleteTestModerationReports(reportIds: string[]): Promise<void> {
  await write(sql`/* deleteTestModerationReports */
    DELETE FROM moderation_reports WHERE id = ANY(${reportIds}::uuid[])`)
}

export async function resolveTestModerationReports(
  reportIds: string[],
  resolutionAction: 'reviewed' | 'actioned' | 'dismissed',
): Promise<void> {
  await write(sql`/* resolveTestModerationReports */
    UPDATE moderation_reports SET reviewed_at = NOW(), resolution_action = ${resolutionAction}
    WHERE id = ANY(${reportIds}::uuid[])`)
}

export async function swapTestModerationReportStatuses(
  pendingReportId: string,
  reviewedReportId: string,
): Promise<void> {
  await Promise.all([
    write(sql`/* swapTestModerationReportStatuses:review */
      UPDATE moderation_reports
      SET reviewed_at = NOW(), resolution_action = 'reviewed'
      WHERE id = ${pendingReportId}::uuid`),
    write(sql`/* swapTestModerationReportStatuses:reopen */
      UPDATE moderation_reports
      SET reviewed_at = NULL, resolution_action = NULL
      WHERE id = ${reviewedReportId}::uuid`),
  ])
}
