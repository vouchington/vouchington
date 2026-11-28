import assert from 'node:assert/strict'
import { read, write } from '@data-stores/psql'
import { getRssFeedsToFetch } from '@services/rss-feeds/get-to-fetch'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

export function registerBackedOffPrefixContract(): void {
  const queryContains = 'getRssFeedsHealthy'
  registerScenarioContract('rss-feeds-to-fetch-backed-off-prefix', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_fetch_states', max: 100 },
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 100 },
      { kind: 'maxProcessedRows', relation: 'mv_rss_feed_crawl_tiers', max: 20 },
      { kind: 'maxProcessedRows', relation: 'urls', max: 100 },
      // 100 PK probes (80 filtered + 20 passed); PG rounds Rows Removed by Filter per loop from 0.8 to 1 -> (0.2 + 1) * 100 = 120.
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 120 },
      { kind: 'noSeqScan', relation: 'rss_feed_fetch_states', queryContains },
      { kind: 'noSeqScan', relation: 'rss_feeds', queryContains },
      { kind: 'noSeqScan', relation: 'urls', queryContains },
      { kind: 'noSeqScan', relation: 'url_hostnames', queryContains },
      {
        kind: 'usesIndexes',
        indexes: ['idx_rss_feed_fetch_states__healthy_fetch_due'],
        noSort: true,
        queryContains,
      },
      { kind: 'usesIndexes', indexes: ['rss_feeds_pkey'], queryContains },
      { kind: 'usesIndexes', indexes: ['urls_pkey'], queryContains },
      { kind: 'usesIndexes', indexes: ['url_hostnames_pkey'], queryContains },
    ],
  })
}

export async function runBackedOffPrefixScenario(anchorAsOf: Date): Promise<void> {
  const { rows: backoffTargets } = await read<{
    hostname_id: string
    prior_backoff: Date | null
  }>(
    `/* explainRssDispatchBackoffTargets */
     SELECT urls.hostname_id, h.network_backoff_ends_at AS prior_backoff
     FROM rss_feed_fetch_states s
     JOIN rss_feeds f ON f.id = s.rss_feed_id
     JOIN urls ON urls.id = f.rss_feed_url_id
     JOIN url_hostnames h ON h.id = urls.hostname_id
     WHERE s.crawl_tier = 5
       AND s.last_fetch_succeeded_at IS NULL
       AND s.last_fetch_failed_at IS NULL
       AND s.rss_feed_id > $1::uuid
     ORDER BY s.rss_feed_id ASC
     LIMIT 80`,
    [seedUuid(2100, '08')],
  )
  assert.equal(backoffTargets.length, 80)
  const backoffHostnameIds = backoffTargets.map(row => row.hostname_id)
  const priorBackoffs = backoffTargets.map(row => row.prior_backoff)
  await write(
    `/* explainRssDispatchSetBackoff */
     UPDATE url_hostnames
     SET network_backoff_ends_at = CURRENT_TIMESTAMP + interval '1 hour'
     WHERE id = ANY($1::uuid[])`,
    [backoffHostnameIds],
  )
  try {
    await runAndCapture(
      'rss-feeds-to-fetch-backed-off-prefix',
      async () => {
        const page = await getRssFeedsToFetch({
          limit: 25,
          rawBudget: 100,
          asOf: anchorAsOf,
          cursor: { lane: 5, afterLastSucceededAt: null, afterId: seedUuid(2100, '08') },
        })
        assert.equal(page.rawRowsRead, 100)
        assert.equal(page.feeds.length, 20)
        assert.equal(page.nextCursor?.lane, 5)
        assert.equal(page.nextCursor?.afterLastSucceededAt, null)
      },
      undefined,
      undefined,
      { exactCapturedNames: ['getRssFeedsHealthy'] },
    )
  } finally {
    await write(
      `/* explainRssDispatchRestoreBackoff */
       UPDATE url_hostnames h
       SET network_backoff_ends_at = prev.prior_backoff
       FROM unnest($1::uuid[], $2::timestamptz[]) AS prev(id, prior_backoff)
       WHERE h.id = prev.id`,
      [backoffHostnameIds, priorBackoffs],
    )
  }
}
