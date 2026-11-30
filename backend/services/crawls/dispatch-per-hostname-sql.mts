import sql from 'sql-template-strings'
import type { CrawlDispatchLane } from '@queues/crawl-dispatch/types'
import { HTML_CRAWL_EXCLUSIVITY_SQL } from './html-crawl-eligibility-sql.mts'
import { CRAWL_DISPATCH_BATCH_MAX } from './work-limits.mts'

const NIL_UUID = '00000000-0000-0000-0000-000000000000'

export function buildPerHostnameLaneQuery(params: {
  hostnameId: string
  lane: CrawlDispatchLane
  cutoff: Date
  afterTimestamp?: string | null
  afterId?: string
  rawLimit: number
}) {
  const { hostnameId, lane, cutoff, afterTimestamp, afterId, rawLimit } = params
  const hardMax = CRAWL_DISPATCH_BATCH_MAX + 1
  const walk =
    lane === 'healthy'
      ? sql`WITH bounded_walk AS NOT MATERIALIZED (
            SELECT s.url_id,
              COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) AS sort_key,
              to_char(s.last_fetch_succeeded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
            FROM url_crawl_states s
            WHERE s.hostname_id = ${hostnameId}::uuid
              AND (s.last_fetch_failed_at IS NULL OR s.last_fetch_failed_at < s.last_fetch_succeeded_at)
              AND COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) <= ${cutoff}::timestamptz
              AND (COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz), s.url_id) > (${afterTimestamp ?? '-infinity'}::timestamptz, ${afterId ?? NIL_UUID}::uuid)
            ORDER BY COALESCE(s.last_fetch_succeeded_at, '-infinity'::timestamptz) ASC, s.url_id ASC
            LIMIT LEAST(${rawLimit}::int, ${hardMax}::int)
          )`
      : sql`WITH bounded_walk AS NOT MATERIALIZED (
            SELECT s.url_id, s.last_fetch_failed_at AS sort_key,
              to_char(s.last_fetch_failed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
            FROM url_crawl_states s
            WHERE s.hostname_id = ${hostnameId}::uuid
              AND s.last_fetch_failed_at IS NOT NULL
              AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
              AND s.last_fetch_failed_at <= ${cutoff}::timestamptz`.append(
          afterTimestamp
            ? sql` AND (s.last_fetch_failed_at, s.url_id) > (${afterTimestamp}::timestamptz, ${afterId ?? NIL_UUID}::uuid)`
            : sql``,
        ).append(sql`
            ORDER BY s.last_fetch_failed_at ASC, s.url_id ASC
            LIMIT LEAST(${rawLimit}::int, ${hardMax}::int)
          )`)

  return walk
    .append(sql`
      , hostname_eligibility AS MATERIALIZED (
        SELECT EXISTS (
          SELECT 1 FROM url_hostnames h
          WHERE h.id = ${hostnameId}::uuid
            AND h.is_crawlable AND NOT h.is_blocked
            AND (h.network_backoff_ends_at IS NULL OR h.network_backoff_ends_at <= CURRENT_TIMESTAMP)
            AND (h.rate_limit_ends_at IS NULL OR h.rate_limit_ends_at <= CURRENT_TIMESTAMP)
        ) AS allowed
      )
      SELECT bw.url_id AS id, bw.cursor_ts, (elig.ok IS NOT NULL) AS eligible,
        (SELECT allowed FROM hostname_eligibility) AS hostname_eligible
      FROM bounded_walk bw
      LEFT JOIN LATERAL (
        SELECT 1 AS ok
        FROM urls u
        WHERE u.id = bw.url_id
          AND (SELECT allowed FROM hostname_eligibility)`)
    .append(HTML_CRAWL_EXCLUSIVITY_SQL)
    .append(sql` LIMIT 1) elig ON TRUE ORDER BY bw.sort_key ASC, bw.url_id ASC`)
}
