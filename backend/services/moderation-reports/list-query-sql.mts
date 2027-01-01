import sql, { type SQLStatement } from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import type { ModerationReportStatusFilter } from './config.mts'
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
import {
  appendModerationReportCursorPredicate,
  appendModerationReportOrder,
  appendModerationReportStatusPredicate,
  severityRankSql,
  type ModerationReportCursor,
  type ModerationReportSort,
} from './sort-sql.mts'

export type ListModerationReportsQueryOptions = {
  limit: number
  status?: ModerationReportStatusFilter
  sort?: ModerationReportSort
  beforeCursor?: ModerationReportCursor
  cursorDirection?: 'after' | 'before'
  includePreview?: boolean
  excludeSystemGenerated?: boolean
  reporterUserId?: string
  allowUnpublishedCommunityPosts?: boolean
}

export function buildListModerationReportsQuery(
  options: ListModerationReportsQueryOptions,
): SQLStatement {
  const {
    limit,
    status = 'pending',
    sort = 'severity',
    beforeCursor,
    cursorDirection = 'after',
    excludeSystemGenerated = false,
    reporterUserId,
    allowUnpublishedCommunityPosts = false,
  } = options

  const query = sql`
    SELECT
      r.id,
      r.case_id,
      r.created_at,
      to_char(
        r.created_at AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ) AS cursor_created_at,
      r.reviewed_at,
      r.proof_deadline_at,
      r.reporter_user_id,
      reporter_profile.username AS reporter_username,
      reporter_profile.verified_display_name AS reporter_display_name,
      CASE WHEN r.reporter_user_id IS NULL THEN NULL ELSE reporter_profile.id IS NULL END AS reporter_is_deleted,
      r.entity_type,
      r.entity_id,
  `
  appendReportTargetColumns(query, {
    includePreview: options.includePreview ?? true,
    includeRemoval: true,
    omitUnpublishedCommunityPath: allowUnpublishedCommunityPosts,
  })
  query.append(sql`,
      r.reason,
      r.note,
      r.reported_note, r.url_vouch_note_id,
      EXISTS(SELECT 1 FROM url_vouch_notes vn WHERE vn.id=r.url_vouch_note_id AND vn.user_id=r.reported_user_id) AS can_remove_vouch_note,
      r.status,
      r.resolved_by_id,
      resolver_profile.username AS resolver_username,
      resolver_profile.verified_display_name AS resolver_display_name,
      CASE WHEN r.resolved_by_id IS NULL THEN NULL ELSE resolver_profile.id IS NULL END AS resolver_is_deleted,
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
  query.append(reportTargetIsRestrictedSql({ allowUnpublished: allowUnpublishedCommunityPosts }))
  query.append(sql` AS target_is_restricted,
      COALESCE(target_post.is_anonymous, false) AS target_is_anonymous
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
  if (reporterUserId) {
    query.append(sql`
      AND r.reporter_user_id = ${reporterUserId}::uuid
    `)
  }
  if (excludeSystemGenerated) {
    query.append(sql`
      AND u.username IS DISTINCT FROM ${BAN_EVASION_SYSTEM_USERNAME}
    `)
  }
  if (beforeCursor) {
    appendModerationReportCursorPredicate(query, sort, beforeCursor, cursorDirection)
  }
  appendModerationReportOrder(query, sort, limit + 1, cursorDirection === 'before')
  return query
}
