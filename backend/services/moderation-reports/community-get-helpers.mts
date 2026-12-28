import { assertNever } from '@modules/utils/assert-never'
import { read } from '@data-stores/psql'
import sql, { type SQLStatement } from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import { moderatorMembershipSql } from './moderator-content-sql.mts'
import type { PendingModerationReport } from './pending-moderation-report.mts'
import type { ModerationReportCursor, ModerationReportSort } from './sort-sql.mts'

export function sortMergedReports(
  rows: PendingModerationReport[],
  sort: ModerationReportSort,
): PendingModerationReport[] {
  return rows.toSorted((a, b) => {
    if (sort === 'severity') {
      if (b.cursor_severity_rank !== a.cursor_severity_rank)
        return b.cursor_severity_rank - a.cursor_severity_rank
      if (b.cursor_report_count !== a.cursor_report_count)
        return b.cursor_report_count - a.cursor_report_count
    } else if (sort === 'most_reported') {
      if (b.cursor_report_count !== a.cursor_report_count)
        return b.cursor_report_count - a.cursor_report_count
    }
    const asc = sort === 'created_at_asc'
    // Report creation time comes from the UUIDv7 ID, which is also the SQL tie-breaker.
    if (a.id === b.id) return 0
    return asc ? (a.id < b.id ? -1 : 1) : a.id > b.id ? -1 : 1
  })
}

export async function fetchBanEvasionReports(
  communityId: string,
  limit: number,
  sort?: ModerationReportSort,
  afterCursor?: ModerationReportCursor,
  excludeUserId?: string | null,
): Promise<PendingModerationReport[]> {
  const query = sql`/* fetchBanEvasionReports */
    SELECT
      r.id,
      r.created_at,
      to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_created_at,
      r.reviewed_at,
      r.reporter_user_id,
      reporter_profile.username AS reporter_username,
      reporter_profile.verified_display_name AS reporter_display_name,
      CASE WHEN r.reporter_user_id IS NULL THEN NULL ELSE reporter_profile.id IS NULL END AS reporter_is_deleted,
      'user'::moderation_report_entity_types AS entity_type,
      r.reported_user_id AS entity_id,
      COALESCE(NULLIF(BTRIM(tu_profile.verified_display_name), ''), tu_profile.username, 'user') AS target_label,
      NULL::jsonb AS target_content,
      '/user/' || tu_profile.username AS target_path,
      '/user/' || tu_profile.username || '/admin' AS admin_action_path,
      r.reported_user_id::text AS target_user_id,
      (tu.id IS NOT NULL AND tu.deleted_at IS NULL) AS target_available,
      r.reason,
      r.note,
      -- Pending by construction: the WHERE clause below requires r.reviewed_at IS NULL.
      'pending'::text AS status,
      r.resolved_by_id,
      NULL::text AS resolver_username,
      NULL::text AS resolver_display_name,
      NULL::boolean AS resolver_is_deleted,
      NULL::timestamptz AS escalated_at,
      NULL::uuid AS escalated_by_id,
      true AS is_system_generated,
      false AS automatic_judgement_enabled,
      1 AS report_count,
      1 AS cursor_report_count,
      0 AS cursor_severity_rank,
      false AS target_is_restricted,
      false AS target_is_anonymous,
      false AS target_pending_community_review,
      false AS target_automod_held,
      false AS rejection_reason_visible,
      NULL::text AS target_review_version
    FROM moderation_reports r
    JOIN users ban_sys ON ban_sys.id = r.reporter_user_id AND ban_sys.username = ${BAN_EVASION_SYSTEM_USERNAME}
    LEFT JOIN view_users_public reporter_profile ON reporter_profile.id = r.reporter_user_id
    JOIN community_members cm
      ON cm.user_id = r.reported_user_id
      AND cm.community_id = ${communityId}
      AND cm.suspected_ban_evader_at IS NOT NULL
      AND cm.suspected_ban_evader_dismissed_at IS NULL
      AND cm.removed_at IS NULL
    LEFT JOIN users tu ON tu.id = r.reported_user_id
    LEFT JOIN view_users_public tu_profile ON tu_profile.id = r.reported_user_id
    WHERE r.reviewed_at IS NULL
      AND r.reported_user_id IS NOT NULL
      AND r.community_id = ${communityId}
      AND NOT EXISTS (
        SELECT 1 FROM community_members moderator_member
        WHERE moderator_member.user_id = ${excludeUserId ?? null}::uuid
          AND `.append(
    moderatorMembershipSql('moderator_member', sql`${communityId}`, sql`r.reported_user_id`),
  ).append(sql`
      )
  `)
  if (afterCursor) query.append(banEvasionAfterCursor(sort, afterCursor))
  query.append(banEvasionOrderAndLimit(sort, limit))
  const { rows } = await read<PendingModerationReport>(query)
  return rows
}

function banEvasionAfterCursor(
  sort: ModerationReportSort | undefined,
  afterCursor: Exclude<ModerationReportCursor, null>,
): SQLStatement {
  switch (sort) {
    case 'severity': {
      const severityRank = afterCursor.severityRank ?? 0
      const reportCount = afterCursor.reportCount ?? 0
      return sql` AND (0 < ${severityRank} OR (0 = ${severityRank} AND (1 < ${reportCount} OR (1 = ${reportCount} AND r.id < ${afterCursor.id}::uuid))))`
    }
    case 'most_reported': {
      const reportCount = afterCursor.reportCount ?? 0
      return sql` AND (1 < ${reportCount} OR (1 = ${reportCount} AND r.id < ${afterCursor.id}::uuid))`
    }
    case 'created_at_asc':
      return sql` AND r.id > ${afterCursor.id}::uuid`
    case 'created_at_desc':
    case undefined:
      return sql` AND r.id < ${afterCursor.id}::uuid`
    default:
      return assertNever(sort, 'Unknown moderation report sort')
  }
}

function banEvasionOrderAndLimit(
  sort: ModerationReportSort | undefined,
  limit: number,
): SQLStatement {
  switch (sort) {
    case 'created_at_asc':
      return sql` ORDER BY r.id ASC LIMIT ${limit}`
    case 'severity':
    case 'most_reported':
    case 'created_at_desc':
    case undefined:
      return sql` ORDER BY r.id DESC LIMIT ${limit}`
    default:
      return assertNever(sort, 'Unknown moderation report sort')
  }
}
