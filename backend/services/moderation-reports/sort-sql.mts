import { read } from '@data-stores/psql'
import assert from 'http-assert'
import sql, { type SQLStatement } from 'sql-template-strings'
import { BAN_EVASION_SYSTEM_USERNAME } from '@services/users/constants'
import type { ModerationReportStatus } from './config.mts'
import {
  appendLatestJudgementLateral,
  appendTargetReportCountLateral,
} from './target-enrichment-sql.mts'
import type { ModerationReportStatusSqlAlias } from './target-metadata.mts'

export type ModerationReportSort =
  | 'severity'
  | 'most_reported'
  | 'created_at_desc'
  | 'created_at_asc'

export type ModerationReportCursor = {
  id: string
  reportCount?: number
  severityRank?: number
} | null

type RankedIdOrder = 'asc' | 'desc'

export function appendModerationReportCursorPredicate(
  query: SQLStatement,
  sort: ModerationReportSort,
  cursor: Exclude<ModerationReportCursor, null>,
  direction: 'after' | 'before' = 'after',
  rankedIdOrder: RankedIdOrder = 'asc',
): void {
  const after = direction === 'after'
  const ranked = sort === 'severity' || sort === 'most_reported'
  const idAscending = ranked ? rankedIdOrder === 'asc' : sort === 'created_at_asc'
  const idComparator = idAscending === after ? sql`>` : sql`<`
  if (!ranked) {
    query
      .append(sql` AND r.id `)
      .append(idComparator)
      .append(sql` ${cursor.id}::uuid`)
    return
  }

  const rankComparator = after ? sql`<` : sql`>`
  const reportCount = cursor.reportCount ?? 0
  query.append(sql` AND (`)
  if (sort === 'severity') {
    const severityRank = cursor.severityRank ?? 0
    query
      .append(severityRankSql())
      .append(sql` `)
      .append(rankComparator)
      .append(sql` ${severityRank} OR (`)
    query.append(severityRankSql()).append(sql` = ${severityRank} AND (`)
  }
  query
    .append(sql`report_counts.report_count `)
    .append(rankComparator)
    .append(sql` ${reportCount} OR (report_counts.report_count = ${reportCount} AND r.id `)
    .append(idComparator)
    .append(sql` ${cursor.id}::uuid`)
    .append(sort === 'severity' ? sql`))))` : sql`))`)
}

export function appendModerationReportOrder(
  query: SQLStatement,
  sort: ModerationReportSort,
  limit: number,
  reversed = false,
  rankedIdOrder: RankedIdOrder = 'asc',
): void {
  const ranked = sort === 'severity' || sort === 'most_reported'
  const idAscending = ranked ? rankedIdOrder === 'asc' : sort === 'created_at_asc'
  const idDirection = idAscending !== reversed ? sql`ASC` : sql`DESC`
  const rankDirection = reversed ? sql`ASC` : sql`DESC`

  query.append(sql` ORDER BY `)
  if (sort === 'severity')
    query
      .append(severityRankSql())
      .append(sql` `)
      .append(rankDirection)
      .append(sql`, `)
  if (ranked)
    query
      .append(sql`report_counts.report_count `)
      .append(rankDirection)
      .append(sql`, `)
  query
    .append(sql`r.id `)
    .append(idDirection)
    .append(sql` LIMIT ${limit}`)
}

export function severityRankSql(): SQLStatement {
  return sql`CASE latest_judgement.recommended_action
    WHEN 'escalate' THEN 4
    WHEN 'remove' THEN 3
    WHEN 'warn' THEN 2
    WHEN 'no_action' THEN 1
    ELSE 0
  END`
}

export function appendModerationReportStatusPredicate(
  query: SQLStatement,
  alias: ModerationReportStatusSqlAlias,
  status: ModerationReportStatus,
): void {
  if (status === 'pending') {
    query.append(`${alias}.reviewed_at IS NULL`)
    return
  }
  query.append(`${alias}.reviewed_at IS NOT NULL AND ${alias}.resolution_action = `)
  query.append(sql`${status}::moderation_report_resolution_actions`)
}

export async function assertMutableSortCursorIsCurrent(
  cursor: Exclude<ModerationReportCursor, null>,
  sort: ModerationReportSort,
  status: ModerationReportStatus,
  options: { excludeSystemGenerated?: boolean } = {},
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
  status: ModerationReportStatus,
  options: { excludeSystemGenerated?: boolean } = {},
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
    WHERE r.id = ${reportId}::uuid
      AND `)
  appendModerationReportStatusPredicate(query, 'r', status)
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
  return (await read<{ report_count: number; severity_rank: number }>(query)).rows[0] ?? null
}
