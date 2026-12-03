import { read, type QueryOptions } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import type { ModerationReportStatusFilter } from './config.mts'
import {
  appendModerationReportStatusPredicate,
  severityRankSql,
  type ModerationReportCursor,
  type ModerationReportSort,
} from './sort-sql.mts'
import {
  appendLatestJudgementLateral,
  appendTargetReportCountLateral,
} from './target-enrichment-sql.mts'

type CursorSortOptions = QueryOptions & {
  excludeSystemGenerated?: boolean
  reporterUserId?: string
}

export async function assertMutableSortCursorIsCurrent(
  cursor: Exclude<ModerationReportCursor, null>,
  sort: ModerationReportSort,
  status: ModerationReportStatusFilter,
  options: CursorSortOptions = {},
): Promise<void> {
  if (sort !== 'severity' && sort !== 'most_reported') return
  assert(cursor.reportCount !== undefined, 422, 'Invalid cursor')
  if (sort === 'severity' && cursor.severityRank === undefined) assert(false, 422, 'Invalid cursor')

  const current = await getModerationReportCursorSortKeys(cursor.id, status, options)
  if (!current || current.report_count !== cursor.reportCount) {
    assert(false, 422, 'Invalid cursor')
  }
  if (sort === 'severity' && current.severity_rank !== cursor.severityRank) {
    assert(false, 422, 'Invalid cursor')
  }
}

async function getModerationReportCursorSortKeys(
  reportId: string,
  status: ModerationReportStatusFilter,
  options: CursorSortOptions = {},
): Promise<{ report_count: number; severity_rank: number } | null> {
  const query = sql`/* getModerationReportCursorSortKeys */
    SELECT
      report_counts.report_count,
      `
  query.append(severityRankSql())
  query.append(sql` AS severity_rank
    FROM moderation_reports r`)
  appendTargetReportCountLateral(query, status, Boolean(options.excludeSystemGenerated))
  appendLatestJudgementLateral(query)
  query.append(sql`
    WHERE r.id = ${reportId}::uuid`)
  if (status !== 'all') {
    query.append(sql`
      AND `)
    appendModerationReportStatusPredicate(query, 'r', status)
  }
  if (options.reporterUserId) {
    query.append(sql`
      AND r.reporter_user_id = ${options.reporterUserId}::uuid`)
  }
  query.append(sql`
  `)
  if (options.excludeSystemGenerated) {
    query.append(sql`
      AND NOT EXISTS (
        SELECT 1
        FROM users ru
        WHERE ru.id = r.reporter_user_id
          AND ru.username = ${BAN_EVASION_SYSTEM_USERNAME}
      )
    `)
  }
  query.append(sql`
    LIMIT 1
  `)
  return (
    (await read<{ report_count: number; severity_rank: number }>(query, options)).rows[0] ?? null
  )
}
