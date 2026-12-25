import assert from 'node:assert/strict'
import { read } from '@data-stores/psql'
import { getRssFeedItemClassifierContent } from '@services/rss-feed-items/get-classifier-content'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

/** The hard maximum of `cluster_candidate_limit`, plus the incoming item. */
const ITEM_COUNT = 51

export async function runRssItemClassifierContentCapacityScenario(): Promise<void> {
  const scenario = 'rss-item-classifier-content-at-cap'
  const guids = Array.from({ length: ITEM_COUNT }, (_, index) => `seed-item-guid-${8_000 + index}`)
  const { rows } = await read<{ id: string }>(
    `/* readExplainClassifierContentItems */
    SELECT id FROM rss_feed_item_guids WHERE guid = ANY($1::text[])`,
    [guids],
  )
  assert.equal(rows.length, ITEM_COUNT)
  const ids = rows.map(row => row.id)
  registerScenarioContract(scenario, {
    crossPartition: {
      rss_feed_items: 'Clustering candidates can be spread across item partitions.',
    },
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: ITEM_COUNT },
      // 204 measured: two sources per item, and a hash join evaluates the lookup twice (+20%).
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_sources',
        max: Math.ceil(ITEM_COUNT * 4 * 1.2),
      },
      {
        kind: 'boundedIndexRead',
        keys: ['rss_feed_item_id'],
        relation: 'rss_feed_item_sources',
        index: 'idx_rss_feed_item_sources__item_feed',
      },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const content = await getRssFeedItemClassifierContent(ids)
      assert.equal(content.size, ITEM_COUNT)
    },
    undefined,
    'getRssFeedItemClassifierContent',
  )
}
