import { read } from '@data-stores/psql'
import { getMaxUuidv7ForDate, getMinUuidv7ForDate } from '@modules/utils/ids'
import sql from 'sql-template-strings'
import { getReportingDayBounds, getReportingWindows } from './windows.mts'

export const growthCountColumns = [
  'user_count',
  'post_count',
  'review_count',
  'experience_count',
  'discussion_count',
  'comment_count',
  'story_count',
  'approved_count',
  'reviewed_count',
  'follow_count',
  'vote_count',
  'retained_vote_count',
] as const
export type GrowthDayCounts = { day: string } & Record<(typeof growthCountColumns)[number], number>

export async function readGrowthDayCounts(
  periodStart: Date,
  now = new Date(),
  strictStart = true,
  scope: 'all' | 'content' | 'users' | 'engagement' | 'user-follow-totals' = 'all',
): Promise<GrowthDayCounts[]> {
  const { rows } = await read<GrowthDayCounts>(
    sql`/* readGrowthDayCounts */ `.append(
      buildGrowthDayCounts(periodStart, now, strictStart, scope),
    ),
  )
  return rows
}

function buildGrowthDayCounts(
  periodStart: Date,
  now: Date,
  strictStart: boolean,
  scope: 'all' | 'content' | 'users' | 'engagement' | 'user-follow-totals',
) {
  const windows = getGrowthReadWindows(periodStart, now, strictStart)
  const postPredicate = buildUuidRangePredicate(windows, periodStart, strictStart)
  const todayEndDay = windows.today.end.toISOString().slice(0, 10)
  const statement = sql`WITH source_counts AS (
    SELECT day, user_count, post_count, review_count, experience_count, discussion_count,
      comment_count, story_count, approved_count, reviewed_count, follow_count, vote_count, retained_vote_count
    FROM growth_metric_daily_totals WHERE day >= ${windows.completed.start.toISOString().slice(0, 10)}::date AND day < ${windows.completed.end.toISOString().slice(0, 10)}::date`
  if (scope === 'all' || scope === 'content' || scope === 'engagement') {
    statement
      .append(sql` UNION ALL
      SELECT (created_at AT TIME ZONE 'UTC')::date,
        0, count(*), count(*) FILTER (WHERE post_type = 'review'),
        count(*) FILTER (WHERE post_type = 'experience'), count(*) FILTER (WHERE post_type = 'discussion'),
        count(*) FILTER (WHERE post_type = 'comment'), count(*) FILTER (WHERE post_type = 'story'),
        count(*) FILTER (WHERE approved_at IS NOT NULL),
        count(*) FILTER (WHERE approved_at IS NOT NULL OR rejected_at IS NOT NULL), 0, 0, 0
      FROM posts WHERE deleted_at IS NULL AND `)
      .append(postPredicate)
    if (scope === 'engagement') statement.append(" AND post_type = 'comment'")
    statement.append(' GROUP BY 1')
  }
  if (scope === 'all' || scope === 'users' || scope === 'user-follow-totals') {
    statement
      .append(sql` UNION ALL
      SELECT (created_at AT TIME ZONE 'UTC')::date,
        count(*), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
      FROM users WHERE deleted_at IS NULL AND created_at IS NOT NULL AND `)
      .append(postPredicate)
      .append(' GROUP BY 1')
  }
  if (scope === 'all' || scope === 'engagement') {
    statement
      .append(sql` UNION ALL
      SELECT (created_at AT TIME ZONE 'UTC')::date,
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, count(*), 0
      FROM post_votes WHERE score IS NOT NULL AND NOT (score IN (-2, 2) AND NOT score_is_semantic) AND `)
      .append(postPredicate).append(sql`
      GROUP BY 1
      UNION ALL
      SELECT day, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, count
      FROM post_vote_retained_daily_counts WHERE (day >= ${windows.today.start.toISOString().slice(0, 10)}::date AND day <= ${todayEndDay}::date)
        OR (day >= ${(windows.firstPartial?.start ?? windows.today.start).toISOString().slice(0, 10)}::date AND day < ${(windows.firstPartial?.end ?? windows.today.start).toISOString().slice(0, 10)}::date)`)
  }
  if (scope === 'all' || scope === 'engagement' || scope === 'user-follow-totals') {
    statement.append(sql` UNION ALL
      SELECT (created_at AT TIME ZONE 'UTC')::date,
        0, 0, 0, 0, 0, 0, 0, 0, 0, count(*), 0, 0
      FROM relation__user__follow__user WHERE deleted_at IS NULL AND (
        (created_at >= ${windows.firstPartial?.start ?? windows.today.start} AND created_at < ${windows.firstPartial?.end ?? windows.today.start})
        OR (created_at >= ${windows.today.start} AND created_at <= ${windows.today.end})) GROUP BY 1`)
  }
  statement.append(') SELECT day::text')
  for (const column of growthCountColumns) statement.append(`, sum(${column})::int AS ${column}`)
  statement.append(' FROM source_counts GROUP BY day ORDER BY day')
  return statement
}

export async function countGrowthActiveAuthors(
  periodStart: Date,
  now = new Date(),
): Promise<number> {
  const query =
    sql`/* countGrowthActiveAuthors */ SELECT count(DISTINCT author_user_id)::int AS count FROM (`
      .append(buildActiveAuthorLegs(periodStart, now, false))
      .append(') authors')
  const { rows } = await read<{ count: number }>(query)
  return rows[0]!.count
}

// Rollup rows for completed days plus raw posts for the partial/current days, tagged with
// is_dau so one statement can count several windows from one shared source.
function buildActiveAuthorLegs(periodStart: Date, now: Date, isDau: boolean) {
  const windows = getGrowthReadWindows(periodStart, now, true)
  return sql`
      SELECT authors.author_user_id, ${isDau}::boolean AS is_dau FROM growth_metric_daily_post_authors authors
      JOIN growth_metric_daily_totals totals ON totals.id = authors.growth_metric_daily_total_id
      WHERE totals.day >= ${windows.completed.start.toISOString().slice(0, 10)}::date AND totals.day < ${windows.completed.end.toISOString().slice(0, 10)}::date
      UNION ALL
      SELECT created_by_id, ${isDau}::boolean FROM posts WHERE deleted_at IS NULL AND `.append(
    buildUuidRangePredicate(windows, periodStart, true),
  )
}

// DAU and MAU come from one statement over one source. The DAU window is read from raw posts
// and also feeds MAU, so every DAU author is a MAU author even when a rollup row is stale.
function buildGrowthDauMau(dauStart: Date, mauStart: Date, now: Date) {
  const dauWindows = getGrowthReadWindows(dauStart, now, true)
  return sql`/* countGrowthDauMau */
    SELECT (count(DISTINCT author_user_id) FILTER (WHERE is_dau))::int AS dau,
      count(DISTINCT author_user_id)::int AS mau FROM (`
    .append(buildActiveAuthorLegs(mauStart, now, false))
    .append(sql` UNION ALL
      SELECT created_by_id, true FROM posts WHERE deleted_at IS NULL AND `)
    .append(buildUuidRangePredicate(dauWindows, dauStart, true))
    .append(') authors')
}

function buildUuidRangePredicate(
  windows: ReturnType<typeof getReportingWindows>,
  periodStart: Date,
  strictStart: boolean,
) {
  const firstStart = getMinUuidv7ForDate(windows.firstPartial?.start ?? windows.today.start)
  const firstEnd = getMinUuidv7ForDate(windows.firstPartial?.end ?? windows.today.start)
  const todayStart = getMinUuidv7ForDate(windows.today.start)
  const todayEnd = getMaxUuidv7ForDate(windows.today.end)
  return sql`((id > ${firstStart} AND id < ${firstEnd}) OR ((id > ${todayStart} OR (id = ${todayStart} AND ${!strictStart || periodStart < windows.today.start})) AND id <= ${todayEnd}))`
}

export async function countGrowthDauMau(
  dauStart: Date,
  mauStart: Date,
  now = new Date(),
): Promise<{ dau: number; mau: number }> {
  const { rows } = await read<{ dau: number; mau: number }>(
    buildGrowthDauMau(dauStart, mauStart, now),
  )
  return rows[0]!
}

function getGrowthReadWindows(periodStart: Date, now: Date, strictStart: boolean) {
  const windows = getReportingWindows(periodStart, now)
  if (strictStart && !windows.firstPartial && periodStart < windows.completed.end) {
    const firstDay = getReportingDayBounds(periodStart)
    windows.firstPartial = { start: periodStart, end: firstDay.end }
    windows.completed.start = firstDay.end
  }
  return windows
}

export async function readGrowthRequestFacts(periodStart: Date, now: Date) {
  const dayQuery =
    sql`/* readGrowthRequestDayCounts */ SELECT 'period'::text AS request_window, facts.* FROM (`
      .append(buildGrowthDayCounts(periodStart, now, true, 'all'))
      .append(sql`) facts UNION ALL SELECT 'all'::text AS request_window, facts.* FROM (`)
      .append(buildGrowthDayCounts(new Date(0), now, false, 'user-follow-totals'))
      .append(') facts ORDER BY request_window, day')
  const [days, activeUsers, { dau, mau }] = await Promise.all([
    read<GrowthDayCounts & { request_window: string }>(dayQuery),
    countGrowthActiveAuthors(periodStart, now),
    countGrowthDauMau(
      new Date(now.getTime() - 86_400_000),
      new Date(now.getTime() - 30 * 86_400_000),
      now,
    ),
  ])
  return {
    days: days.rows.filter(row => row.request_window === 'period'),
    allDays: days.rows.filter(row => row.request_window === 'all'),
    activeUsers,
    dau,
    mau,
  }
}
export type GrowthRequestFacts = Awaited<ReturnType<typeof readGrowthRequestFacts>>
