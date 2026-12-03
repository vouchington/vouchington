import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { beginTransaction } from '@data-stores/psql'
import { getRssFeedByIdToFetch } from '@services/rss-feeds/get-by-id-to-fetch'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { seedUuid } from '../seed-data/common.mts'

export async function runRssCrawlFetchLookupCapacity(): Promise<void> {
  const scenario = 'rss-crawl-feed-lookup-at-cap'
  const cohort = `explain-fetch-lookup-${randomUUID()}`
  const hostnameId = seedUuid(0, '02')
  const due = `${cohort}-due`
  const recent = `${cohort}-recent`
  const disabled = `${cohort}-disabled`
  const base = 'https://seed-host-0.example.com/'
  await using transaction = await beginTransaction()
  const { rows: feeds } = await transaction<{
    id: string
    title: string
  }>(sql`/* seedExplainFetchLookupFeeds */
    WITH owners AS (
      INSERT INTO topics (name, slug, created_via, gemini_embedding_2_content_sha256)
      SELECT name, name, 'system', decode(repeat('00',32),'hex')
      FROM unnest(${[due, recent, disabled]}::text[]) AS fixture(name)
      RETURNING id, name
    ), feed_urls AS (
      INSERT INTO urls (url, hostname_id, search_params)
      SELECT ${base} || name, ${hostnameId}, '{}'::jsonb FROM owners RETURNING id, url
    )
    INSERT INTO rss_feeds (rss_feed_url_id, topic_id, title, created_via)
    SELECT feed_urls.id, owners.id, owners.name, 'system'
    FROM owners JOIN feed_urls ON feed_urls.url = ${base} || owners.name
    RETURNING id, title`)
  const dueFeed = feeds.find(feed => feed.title === due)
  const recentFeed = feeds.find(feed => feed.title === recent)
  const disabledFeed = feeds.find(feed => feed.title === disabled)
  assert.ok(dueFeed && recentFeed && disabledFeed)
  await transaction(sql`/* enableExplainFetchLookupFeeds */
    INSERT INTO rss_feed_setting_changes (change_type, rss_feed_id, is_enabled, reason)
    SELECT 'enablement', id, TRUE, 'EXPLAIN fetch lookup fixture'
    FROM unnest(${[dueFeed.id, recentFeed.id]}::uuid[]) fixture(id)`)
  await transaction(sql`/* stampExplainRecentFetchLookupFeed */
    UPDATE rss_feed_fetch_states
    SET last_fetch_succeeded_at = CURRENT_TIMESTAMP
    WHERE rss_feed_id = ${recentFeed.id}`)
  registerScenarioContract(scenario, {
    allowEmptyResult: true,
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 1 },
      { kind: 'maxProcessedRows', relation: 'rss_feed_fetch_states', max: 1 },
      { kind: 'maxProcessedRows', relation: 'urls', max: 1 },
      { kind: 'maxProcessedRows', relation: 'url_hostnames', max: 1 },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const fetchable = await getRssFeedByIdToFetch(dueFeed.id, { query: transaction })
      assert.equal(fetchable?.id, dueFeed.id)
      assert.equal(fetchable.url, base + due)
      assert.equal(fetchable.url_hostname_id, hostnameId)
      assert.equal(await getRssFeedByIdToFetch(recentFeed.id, { query: transaction }), null)
      const manual = await getRssFeedByIdToFetch(recentFeed.id, { ttl: 0, query: transaction })
      assert.equal(manual?.id, recentFeed.id)
      assert.equal(manual.url, base + recent)
      assert.equal(
        await getRssFeedByIdToFetch(disabledFeed.id, { ttl: 0, query: transaction }),
        null,
      )
    },
    undefined,
    'getRssFeedByIdToFetch',
    { transaction },
  )
}
