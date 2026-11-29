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
  // Production raw_read_budget is ~10x batch_size (1000 vs 100). When all rows are eligible,
  // PostgreSQL's WindowAgg Run Condition stops hydration at row limit + 2 (26 emitted + 1 stop
  // row = 27) instead of hydrating all 250 rawBudget rows.
  registerScenarioContract('rss-feeds-to-fetch-eligible-raw-budget', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_fetch_states', max: 27 },
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 27 },
      { kind: 'maxProcessedRows', relation: 'mv_rss_feed_crawl_tiers', max: 27 },
      { kind: 'maxProcessedRows', relation: 'urls', max: 27 },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 27 },
      { kind: 'custom', name: 'rssDispatchEligibleRawBudgetBuffers' },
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
        // Short page: 80 backed-off + 20 eligible < limit 25; all 100 rows are consumed.
        const shortPage = await getRssFeedsToFetch({
          limit: 25,
          rawBudget: 100,
          asOf: anchorAsOf,
          cursor: { lane: 5, afterLastSucceededAt: null, afterId: seedUuid(2100, '08') },
        })
        assert.equal(shortPage.rawRowsRead, 100)
        assert.equal(shortPage.feeds.length, 20)
        assert.equal(shortPage.nextCursor?.lane, 5)
        assert.equal(shortPage.nextCursor?.afterLastSucceededAt, null)
        assert.equal(shortPage.nextCursor?.afterId, shortPage.feeds.at(-1)?.id)

        // Full page: 80 backed-off + 20 eligible > limit 10; Run Condition stops after the 11th
        // eligible row (91 returned), and cursor stops at the 10th eligible row.
        const fullPage = await getRssFeedsToFetch({
          limit: 10,
          rawBudget: 100,
          asOf: anchorAsOf,
          cursor: { lane: 5, afterLastSucceededAt: null, afterId: seedUuid(2100, '08') },
        })
        assert.equal(fullPage.rawRowsRead, 91)
        assert.equal(fullPage.feeds.length, 10)
        assert.equal(fullPage.nextCursor?.lane, 5)
        assert.equal(fullPage.nextCursor?.afterLastSucceededAt, null)
        assert.equal(fullPage.nextCursor?.afterId, fullPage.feeds.at(-1)?.id)
        assert.notEqual(fullPage.nextCursor?.afterId, shortPage.feeds.at(-1)?.id)
      },
      undefined,
      undefined,
      { exactCapturedNames: ['getRssFeedsHealthy', 'getRssFeedsHealthy'] },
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
  await runAndCapture(
    'rss-feeds-to-fetch-eligible-raw-budget',
    async () => {
      const page = await getRssFeedsToFetch({
        limit: 25,
        rawBudget: 250,
        asOf: anchorAsOf,
        cursor: { lane: 5, afterLastSucceededAt: null, afterId: seedUuid(2100, '08') },
      })
      assert.equal(page.rawRowsRead, 26)
      assert.equal(page.feeds.length, 25)
      assert.equal(page.nextCursor?.lane, 5)
      assert.equal(page.nextCursor?.afterLastSucceededAt, null)
      assert.equal(page.nextCursor?.afterId, page.feeds.at(-1)?.id)
    },
    undefined,
    undefined,
    { exactCapturedNames: ['getRssFeedsHealthy'] },
  )
}
