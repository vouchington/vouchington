import sql, { type SQLStatement } from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import type { ModerationReportStatus } from './config.mts'

const REPORT_TARGET_FK_COLUMNS = [
  'post_id',
  'reported_user_id',
  'hostname_id',
  'rss_feed_item_id',
] as const

/**
 * Count same-status reports on `r`'s active target FK via four guarded branches so Postgres
 * uses each target's index without probing the three inactive entity types.
 * `posts`, `users`, `url_hostnames`, and `rss_feed_item_guids` (referenced by `rss_feed_items.id`)
 * each generate independent UUIDv7 PKs.
 */
export function appendTargetReportCountLateral(
  query: SQLStatement,
  status: ModerationReportStatus,
  excludeSystemGenerated: boolean,
): void {
  query.append(sql`
    LEFT JOIN LATERAL (
      SELECT COUNT(*)::integer AS report_count
      FROM (`)
  for (const [index, targetColumn] of REPORT_TARGET_FK_COLUMNS.entries()) {
    if (index > 0) query.append(sql` UNION ALL `)
    query.append(sql`(SELECT 1 FROM moderation_reports rc WHERE `)
    query.append(`r.${targetColumn} IS NOT NULL AND rc.${targetColumn} = r.${targetColumn} AND `)
    if (status === 'pending') {
      // Matches the partial pending per-target indexes (WHERE reviewed_at IS NULL AND resolution_action IS NULL).
      query.append(sql`rc.reviewed_at IS NULL AND rc.resolution_action IS NULL`)
    } else {
      query.append(
        sql`rc.reviewed_at IS NOT NULL AND rc.resolution_action = ${status}::moderation_report_resolution_actions`,
      )
    }
    if (excludeSystemGenerated) {
      query.append(sql`
        AND NOT EXISTS (
          SELECT 1
          FROM users rcu
          WHERE rcu.id = rc.reporter_user_id
            AND rcu.username = ${BAN_EVASION_SYSTEM_USERNAME}
        )`)
    }
    query.append(sql`)`)
  }
  query.append(sql`
      ) target_reports
    ) report_counts ON true`)
}

/** Latest judgement on `r`'s active target FK via four guarded ordered index probes. */
export function appendLatestJudgementLateral(query: SQLStatement): void {
  query.append(sql`
    LEFT JOIN LATERAL (
      SELECT mj.recommended_action
      FROM (`)
  for (const [index, targetColumn] of REPORT_TARGET_FK_COLUMNS.entries()) {
    if (index > 0) query.append(sql` UNION ALL `)
    query.append(sql`(SELECT id, recommended_action FROM moderation_report_judgements WHERE `)
    query.append(`r.${targetColumn} IS NOT NULL AND ${targetColumn} = r.${targetColumn}`)
    query.append(sql` ORDER BY id DESC LIMIT 1)`)
  }
  query.append(sql`
      ) mj
      ORDER BY mj.id DESC
      LIMIT 1
    ) latest_judgement ON true`)
}
