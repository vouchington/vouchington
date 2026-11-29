import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import type { ModerationReportStatus } from './config.mts'
export type { CommunityBanEvasionContext } from './config.mts'
import { reportAutomaticJudgementEnabledSql } from './automatic-judgement-eligibility.mts'
import {
  appendLatestJudgementLateral,
  appendTargetReportCountLateral,
} from './target-enrichment-sql.mts'
import {
  appendReportTargetColumns,
  moderationReportsWithEntitySql,
  reportTargetIsRestrictedSql,
  reportTargetJoinsSql,
} from './target-metadata.mts'
import { assertMutableSortCursorIsCurrent } from './cursor-sort-keys.mts'
import { applyDeletedTargetLabel } from './deleted-target-label.mts'
import { attachJudgements } from './judgement-attach.mts'
import { attachPostModerationContext } from './post-moderation-context-attach.mts'
import {
  appendModerationReportCursorPredicate,
  appendModerationReportOrder,
  appendModerationReportStatusPredicate,
  severityRankSql,
  type ModerationReportCursor,
  type ModerationReportSort,
} from './sort-sql.mts'
import { attachBanEvasionContext } from './ban-evasion-context-attach.mts'

import type { PendingModerationReport } from './pending-moderation-report.mts'
export type { PendingModerationReport } from './pending-moderation-report.mts'

/** Redacted view: omits reporter identity, note, resolved_by_id, admin path, and the AI
 * judgement (staff-only, since its public_response is derived from reporter notes). */
export type RedactedModerationReport = Omit<
  PendingModerationReport,
  | 'reporter_user_id'
  | 'reporter_username'
  | 'reporter_display_name'
  | 'note'
  | 'resolved_by_id'
  | 'resolver_username'
  | 'resolver_display_name'
  | 'admin_action_path'
  | 'target_is_restricted'
  | 'target_user_id'
  | 'judgement'
  | 'community_ban_evasion'
  | 'is_system_generated'
  | 'automatic_judgement_enabled'
>

export type ListModerationReportsOptions = {
  limit: number
  status?: ModerationReportStatus
  sort?: ModerationReportSort
  beforeCursor?: ModerationReportCursor
  cursorDirection?: 'after' | 'before'
  excludeSystemGenerated?: boolean
}

export async function listModerationReports(options: ListModerationReportsOptions) {
  const {
    limit,
    status = 'pending',
    sort = 'severity',
    beforeCursor,
    cursorDirection = 'after',
    excludeSystemGenerated = false,
  } = options
  if (beforeCursor) {
    await assertMutableSortCursorIsCurrent(beforeCursor, sort, status, { excludeSystemGenerated })
  }

  const query = sql`/* listModerationReports */
    SELECT
      r.id,
      r.case_id,
      r.created_at,
      to_char(
        r.created_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) AS cursor_created_at,
      r.reviewed_at,
      r.reporter_user_id,
      reporter_profile.username AS reporter_username,
      reporter_profile.verified_display_name AS reporter_display_name,
      r.entity_type,
      r.entity_id,
  `
  appendReportTargetColumns(query, { includeAvailable: true })
  query.append(sql`,
      r.reason,
      r.note,
      r.status,
      r.resolved_by_id,
      resolver_profile.username AS resolver_username,
      resolver_profile.verified_display_name AS resolver_display_name,
      report_counts.report_count,
      report_counts.report_count AS cursor_report_count,
      `)
  query.append(severityRankSql())
  query.append(sql` AS cursor_severity_rank,
      /* Keep the redaction contract boolean if reporter joins ever become nullable. */
      COALESCE(u.username = ${BAN_EVASION_SYSTEM_USERNAME}, false) AS is_system_generated,
      `)
  query.append(reportAutomaticJudgementEnabledSql())
  query.append(sql` AS automatic_judgement_enabled,
      `)
  query.append(reportTargetIsRestrictedSql())
  query.append(sql` AS target_is_restricted
    FROM `)
  query.append(moderationReportsWithEntitySql())
  query.append(sql` r
    LEFT JOIN users u ON u.id = r.reporter_user_id
    LEFT JOIN view_users_public reporter_profile ON reporter_profile.id = r.reporter_user_id
    LEFT JOIN view_users_public resolver_profile ON resolver_profile.id = r.resolved_by_id
  `)
  query.append(reportTargetJoinsSql())
  appendTargetReportCountLateral(query, status, excludeSystemGenerated)
  appendLatestJudgementLateral(query)
  query.append(sql`
    WHERE `)
  appendModerationReportStatusPredicate(query, 'r', status)
  query.append(sql`
  `)
  if (excludeSystemGenerated) {
    query.append(sql`
      AND u.username IS DISTINCT FROM ${BAN_EVASION_SYSTEM_USERNAME}
    `)
  }
  if (beforeCursor) {
    appendModerationReportCursorPredicate(query, sort, beforeCursor, cursorDirection)
  }
  appendModerationReportOrder(query, sort, limit + 1, cursorDirection === 'before')

  const { rows } = await read<PendingModerationReport>(query)
  const hasNextPage = rows.length > limit
  let pageRows = hasNextPage ? (rows as PendingModerationReport[]).slice(0, limit) : rows
  if (cursorDirection === 'before') pageRows = pageRows.toReversed()
  // ast-grep-ignore: no-three-sequential-awaits -- attachJudgements returns withJudgements consumed by attachPostModerationContext, whose withContext rows feed attachBanEvasionContext
  const withJudgements = await attachJudgements(pageRows.map(applyDeletedTargetLabel))
  const withContext = await attachPostModerationContext(withJudgements, 'staff')
  const reports = await attachBanEvasionContext(withContext)
  return {
    reports,
    hasNextPage: cursorDirection === 'before' ? Boolean(beforeCursor) : hasNextPage,
    hasPreviousPage: cursorDirection === 'before' ? hasNextPage : Boolean(beforeCursor),
  }
}
