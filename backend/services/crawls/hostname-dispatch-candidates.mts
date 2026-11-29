import { read } from '@data-stores/psql'
import { getMinUuidv7ForDate } from '@modules/utils'
import { getFetchRetryIntervalMs } from '@services/crawlers/fetch-retry-config'
import sql from 'sql-template-strings'
import type { CrawlHostnameDispatchCursor } from '@queues/crawl-dispatch/types'
import { HTML_CRAWL_EXCLUSIVITY_SQL } from './html-crawl-eligibility-sql.mts'

export type HostnameDispatchCandidate = {
  id: string
  has_url: boolean
  is_due: boolean
}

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
  // Probe each candidate hostname's failing lane until the first HTML-eligible URL.
  // Read at most one URL for has_url so the generic plan cannot hash the URL table.
  const statement = sql`/* dispatchCrawlHostnames */
    SELECT id,
      (uh.crawl_swept_at IS NULL OR uh.crawl_swept_at < ${cursor.sweepStartedAt}::timestamptz
        - ${cursor.bucketDays}::integer * INTERVAL '1 day'
        OR (uh.rate_limit_ends_at > uh.crawl_swept_at) IS TRUE
        OR (SELECT TRUE FROM url_crawl_states s
          JOIN urls u ON u.id = s.url_id
          WHERE s.hostname_id = uh.id
            AND s.last_fetch_failed_at IS NOT NULL
            AND (s.last_fetch_succeeded_at IS NULL OR s.last_fetch_failed_at >= s.last_fetch_succeeded_at)
            AND s.last_fetch_failed_at <= ${failingCutoff}::timestamptz`.append(
    HTML_CRAWL_EXCLUSIVITY_SQL,
  ).append(sql`
          LIMIT 1) IS TRUE) AS is_due,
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
  statement.append(sql` ORDER BY uh.id LIMIT ${remaining}`)
  return (await read<HostnameDispatchCandidate>(statement)).rows
}
