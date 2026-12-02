import sql, { type SQLStatement } from 'sql-template-strings'
import type { ModerationReportStatusFilter } from './config.mts'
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

function moderationReportStatusPredicateSql(
  alias: ModerationReportStatusSqlAlias,
  status: ModerationReportStatusFilter,
): SQLStatement {
  switch (status) {
    case 'all':
      return sql`true`
    case 'pending':
      return sql``.append(`${alias}.reviewed_at IS NULL`)
    case 'reviewed':
    case 'actioned':
    case 'dismissed':
      return sql``
        .append(`${alias}.reviewed_at IS NOT NULL AND ${alias}.resolution_action = `)
        .append(sql`${status}::moderation_report_resolution_actions`)
    default: {
      const exhaustive: never = status
      throw new Error(`Unsupported moderation report status filter: ${String(exhaustive)}`)
    }
  }
}

export function appendModerationReportStatusPredicate(
  query: SQLStatement,
  alias: ModerationReportStatusSqlAlias,
  status: ModerationReportStatusFilter,
): void {
  query.append(moderationReportStatusPredicateSql(alias, status))
}
