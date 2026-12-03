import { read, type QueryExecutor } from '@data-stores/psql'
import { RSS_FEED_CRAWL_MAX_VALUES } from './crawl-config.mts'
import type {
  RssFeedDispatchCandidate,
  RssFeedDispatchCursor,
  RssFeedDispatchPage,
} from './get-to-fetch-types.mts'

type EligibleLaneRow<CursorTs extends string | null> = RssFeedDispatchCandidate & {
  eligible: true
  raw_id: string
  raw_cursor_ts: CursorTs
}

type LaneWalkRow<CursorTs extends string | null> =
  | EligibleLaneRow<CursorTs>
  | {
      eligible: false
      raw_id: string
      raw_cursor_ts: CursorTs
      id: null
    }

export type RssFeedDispatchLaneSpec<CursorTs extends string | null> = {
  queryName: 'getRssFeedsHealthy' | 'getRssFeedsFailing'
  lane: number
  priorityGroup: number
  limit: number
  rawBudget: number
  walkOrder: string
  walkSortExpr: string
  walkCursorExpr: string
  walkWhere: string
  walkParams: unknown[]
  nextLaneCursor: { nextCursor?: RssFeedDispatchCursor }
  buildCursor: (row: { raw_id: string; raw_cursor_ts: CursorTs }) => RssFeedDispatchCursor
}

const FEED_HYDRATION_LATERAL = `LEFT JOIN LATERAL (
      SELECT
        rss_feeds.id AS id, urls.url AS url, urls.hostname_id AS url_hostname_id,
        url_hostnames.is_crawlable AS crawlable, rss_feeds.title, rss_feeds.declared_language,
        rss_feeds.last_modified_at, rss_feeds.etag, rss_feeds.feed_type,
        rss_feeds.should_ignore_robots_txt AS feed_ignore_robots_txt,
        url_hostnames.should_ignore_robots_txt AS hostname_ignore_robots_txt,
        rss_feeds.unreliable_status_codes AS feed_unreliable_status_codes,
        url_hostnames.unreliable_status_codes AS hostname_unreliable_status_codes,
        COALESCE(t.crawl_score, 0) AS crawl_score
      FROM rss_feeds
      JOIN urls ON urls.id = rss_feeds.rss_feed_url_id
      JOIN url_hostnames ON url_hostnames.id = urls.hostname_id
      LEFT JOIN mv_rss_feed_crawl_tiers t ON t.rss_feed_id = rss_feeds.id
      WHERE rss_feeds.id = bw.raw_id
        AND (url_hostnames.network_backoff_ends_at IS NULL OR url_hostnames.network_backoff_ends_at <= CURRENT_TIMESTAMP)
        AND (url_hostnames.rate_limit_ends_at IS NULL OR url_hostnames.rate_limit_ends_at <= CURRENT_TIMESTAMP)
      LIMIT 1
    ) feed ON TRUE`

export async function readRssFeedDispatchLane<CursorTs extends string | null>(
  spec: RssFeedDispatchLaneSpec<CursorTs>,
  execute: QueryExecutor = read,
): Promise<RssFeedDispatchPage> {
  if (!Number.isSafeInteger(spec.limit) || spec.limit < 1)
    throw new RangeError('RSS feed limit must be a positive safe integer')
  const rawHardMax = RSS_FEED_CRAWL_MAX_VALUES.raw_read_budget
  const effectiveRawBudget = Math.min(spec.rawBudget, rawHardMax)
  const baseParam = spec.walkParams.length
  const rawBudgetParam = baseParam + 1
  const rawHardMaxParam = baseParam + 2
  const eligibleCapParam = baseParam + 3
  const priorityGroupParam = baseParam + 4
  const laneParam = baseParam + 5

  // Stop hydrating via PostgreSQL's WindowAgg Run Condition once limit + 1 eligible rows have been
  // seen (prev_eligible_count < limit + 1), while keeping rawBudget inside bounded_walk so short
  // pages still return all skipped rows in one statement without a second count query.
  const query = `/* ${spec.queryName} */
    WITH bounded_walk AS NOT MATERIALIZED (
      SELECT
        s.rss_feed_id AS raw_id,
        ${spec.walkSortExpr} AS sort_key,
        ${spec.walkCursorExpr} AS raw_cursor_ts,
        s.last_fetch_succeeded_at, s.last_fetch_failed_at, s.crawl_tier
      FROM rss_feed_fetch_states s
      WHERE ${spec.walkWhere}
      ORDER BY ${spec.walkOrder}
      -- Keep the LIMIT subquery intact. Plain LIMIT $n can switch custom plans to a bitmap scan plus sort.
      LIMIT (SELECT LEAST($${rawBudgetParam}::int, $${rawHardMaxParam}::int))
    ),
    walk_with_eligible_count AS NOT MATERIALIZED (
      SELECT
        bw.raw_id, bw.sort_key, bw.raw_cursor_ts,
        (feed.id IS NOT NULL) AS eligible,
        COUNT(feed.id) OVER (
          ORDER BY bw.sort_key ASC, bw.raw_id ASC
          ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ) AS prev_eligible_count,
        feed.id, feed.url, feed.url_hostname_id, feed.crawlable,
        feed.title, feed.declared_language, feed.last_modified_at, feed.etag,
        bw.last_fetch_succeeded_at, bw.last_fetch_failed_at,
        feed.feed_type, feed.feed_ignore_robots_txt, feed.hostname_ignore_robots_txt,
        feed.feed_unreliable_status_codes, feed.hostname_unreliable_status_codes,
        feed.crawl_score, bw.crawl_tier
      FROM bounded_walk bw
      ${FEED_HYDRATION_LATERAL}
    )
    SELECT
      raw_id, raw_cursor_ts, eligible,
      id, url, url_hostname_id, crawlable,
      title, declared_language, last_modified_at, etag,
      last_fetch_succeeded_at, last_fetch_failed_at,
      feed_type, feed_ignore_robots_txt, hostname_ignore_robots_txt,
      feed_unreliable_status_codes, hostname_unreliable_status_codes,
      crawl_score, crawl_tier,
      $${priorityGroupParam}::int AS priority_group, $${laneParam}::int AS dispatch_lane
    FROM walk_with_eligible_count
    WHERE prev_eligible_count < $${eligibleCapParam}::int
    ORDER BY sort_key ASC, raw_id ASC`

  const { rows } = await execute<LaneWalkRow<CursorTs>>(query, [
    ...spec.walkParams,
    spec.rawBudget,
    rawHardMax,
    spec.limit + 1,
    spec.priorityGroup,
    spec.lane,
  ])

  const rawRowsRead = rows.length
  const consumed: EligibleLaneRow<CursorTs>[] = []
  let lastConsumed: LaneWalkRow<CursorTs> | undefined
  let consumedRows = 0
  for (const row of rows) {
    if (row.eligible) {
      if (consumed.length >= spec.limit) break
      consumed.push(row)
    }
    lastConsumed = row
    consumedRows++
  }
  const laneExhausted = consumedRows === rawRowsRead && rawRowsRead < effectiveRawBudget

  return {
    feeds: consumed.map(stripLaneMeta),
    rawRowsRead,
    ...(laneExhausted
      ? spec.nextLaneCursor
      : lastConsumed
        ? { nextCursor: spec.buildCursor(lastConsumed) }
        : {}),
  }
}

function stripLaneMeta<CursorTs extends string | null>(
  row: EligibleLaneRow<CursorTs>,
): RssFeedDispatchCandidate {
  const { eligible: _e, raw_id: _i, raw_cursor_ts: _c, ...feed } = row
  return feed
}
