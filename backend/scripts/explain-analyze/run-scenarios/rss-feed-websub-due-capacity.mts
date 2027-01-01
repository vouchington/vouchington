import assert from 'node:assert/strict'
import { beginTransaction } from '@data-stores/psql'
import { getDueWebsubSubscriptionIds } from '@services/rss-feeds/websub/subscriptions'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

const PAGE_SIZE = 10

/** The sweep reads one page of due rows, however many subscriptions wait for a later renewal. */
export async function runRssFeedWebsubDueCapacity(): Promise<void> {
  const scenario = 'rss-feed-websub-due-page'
  await using transaction = await beginTransaction()
  const { rowCount } = await transaction(sql`/* seedExplainWebsubSubscriptions */
    INSERT INTO rss_feed_websub_subscriptions
      (rss_feed_id, hub_url, topic_url, secret_ciphertext, next_attempt_at)
    SELECT rss_feed_id, 'https://hub.example/', 'https://publisher.example/' || rss_feed_id,
      'explain-fixture',
      CURRENT_TIMESTAMP + CASE
        WHEN row_number() OVER (ORDER BY rss_feed_id) <= ${PAGE_SIZE * 2} THEN interval '-1 hour'
        ELSE interval '1 day'
      END
    FROM rss_feed_fetch_states`)
  assert.ok((rowCount ?? 0) > PAGE_SIZE * 2)
  await transaction('/* analyzeExplainWebsub */ ANALYZE rss_feed_websub_subscriptions')
  registerScenarioContract(scenario, {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_websub_subscriptions', max: PAGE_SIZE },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const ids = await getDueWebsubSubscriptionIds(PAGE_SIZE, { query: transaction })
      assert.equal(ids.length, PAGE_SIZE)
    },
    undefined,
    'getDueWebsubSubscriptionIds',
    { transaction },
  )
}
