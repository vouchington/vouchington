import { read } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getFetchRetryIntervalMs } from '@services/crawlers/fetch-retry-config'
import sql from 'sql-template-strings'
import type {
  CrawlHostnameDispatchCursor,
  HostnameFailingProbePosition,
} from '@queues/crawl-dispatch/types'
import { HTML_CRAWL_EXCLUSIVITY_SQL } from './html-crawl-eligibility-sql.mts'
import { getCrawlHostnameFailingProbeSize } from './work-limits.mts'

export type HostnameDispatchCandidate = { id: string; has_url: boolean } & (
  | { is_due: boolean }
  | { is_due: null; failingAfter: HostnameFailingProbePosition }
)

/** Seek one distinct leading index value rather than scan all hosts to enumerate thresholds. */
export async function getNextCrawlHostnameBucket(afterDays: number) {
  const { rows } = await read<{ age_threshold_days: number }>(sql`/* nextCrawlHostnameBucket */
    SELECT age_threshold_days FROM url_hostnames
    WHERE is_crawlable AND NOT is_blocked AND age_threshold_days > ${afterDays}::integer
    ORDER BY age_threshold_days LIMIT 1
  `)
  return rows[0]?.age_threshold_days
}

export async function getCrawlHostnameCandidates(
  cursor: CrawlHostnameDispatchCursor & { bucketDays: number },
  remaining: number,
) {
  const sweepStartedAt = new Date(cursor.sweepStartedAt)
  const failingCutoff = new Date(sweepStartedAt.getTime() - getFetchRetryIntervalMs())
  const probeSize = getCrawlHostnameFailingProbeSize()
  const after = cursor.failingProbe
  const rawFailures = sql`
    SELECT s.url_id, s.last_fetch_failed_at FROM url_crawl_states s
    WHERE s.hostname_id = uh.id
      AND s.last_fetch_failed_at IS NOT NULL
      AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
      AND s.last_fetch_failed_at <= ${failingCutoff}::timestamptz`
  if (after) {
    rawFailures.append(sql` AND (s.last_fetch_failed_at, s.url_id)
      > (${after.afterTimestamp}::timestamptz, ${after.afterId}::uuid)`)
  }
  rawFailures.append(sql` ORDER BY s.last_fetch_failed_at, s.url_id
    LIMIT ${probeSize}`)

  // A full page without a match returns its last raw key. A short page proves exhaustion.
  // The scalar has_url lookup reads one row, including in the generic plan.
  const statement = sql`/* dispatchCrawlHostnames */
    SELECT id,
      CASE WHEN uh.crawl_swept_at IS NULL OR uh.crawl_swept_at < ${cursor.sweepStartedAt}::timestamptz
        - ${cursor.bucketDays}::integer * INTERVAL '1 day'
        OR (uh.rate_limit_ends_at > uh.crawl_swept_at) IS TRUE
        THEN 'true'::jsonb
        ELSE (
          SELECT CASE WHEN html.ok IS NOT NULL THEN 'true'::jsonb
            ELSE jsonb_build_object(
              'afterTimestamp', to_char(page.last_fetch_failed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
              'afterId', page.url_id
            ) END
          FROM (
            SELECT raw.url_id, raw.last_fetch_failed_at,
              ROW_NUMBER() OVER (ORDER BY raw.last_fetch_failed_at, raw.url_id) AS position
            FROM (`
    .append(rawFailures)
    .append(sql`) raw
          ) page
          LEFT JOIN LATERAL (
            SELECT TRUE AS ok FROM urls u WHERE u.id = page.url_id`)
    .append(HTML_CRAWL_EXCLUSIVITY_SQL).append(sql`
            LIMIT 1
          ) html ON TRUE
          WHERE html.ok IS NOT NULL OR page.position = ${probeSize}
          ORDER BY page.last_fetch_failed_at, page.url_id LIMIT 1
        ) END AS wakeup,
      (SELECT TRUE FROM urls WHERE urls.hostname_id = uh.id LIMIT 1) IS TRUE AS has_url
    FROM url_hostnames uh
    WHERE uh.is_crawlable AND NOT uh.is_blocked
      AND (uh.network_backoff_ends_at IS NULL
        OR uh.network_backoff_ends_at <= CURRENT_TIMESTAMP)
      AND (uh.rate_limit_ends_at IS NULL
        OR uh.rate_limit_ends_at <= CURRENT_TIMESTAMP)
      AND uh.age_threshold_days = ${cursor.bucketDays}
      AND uh.id < ${getMinUuidv7ForDate(sweepStartedAt)}::uuid
`)
  if (cursor.afterId) statement.append(sql` AND uh.id > ${cursor.afterId}::uuid`)
  if (after) statement.append(sql` AND uh.id = ${after.hostnameId}::uuid`)
  statement.append(sql` ORDER BY uh.id LIMIT ${after ? 1 : remaining}`)
  const { rows } = await read<{
    id: string
    has_url: boolean
    wakeup: true | HostnameFailingProbePosition | null
  }>(statement)
  return rows.map(({ id, has_url, wakeup }): HostnameDispatchCandidate =>
    wakeup !== null && wakeup !== true
      ? { id, has_url, is_due: null, failingAfter: wakeup }
      : { id, has_url, is_due: wakeup === true },
  )
}
