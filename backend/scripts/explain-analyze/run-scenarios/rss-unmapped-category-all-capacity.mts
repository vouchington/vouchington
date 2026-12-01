import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { getUnmappedRssFeedItemCategories } from '@services/rss-feed-items/unmapped-categories'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'

// The staff page lists every status with one ordered walk over the triage rows.
export async function captureAllCategories(
  limit: number,
  ranked: string[],
  background: string[],
): Promise<void> {
  const deepCursorIndex = 1_500
  const {
    rows: [corpus],
  } = await write<{ counts: number }>(sql`/* countExplainUnmappedCategoryAllCorpus */
    SELECT count(*)::int AS counts FROM rss_feed_item_unmapped_category_counts`)
  assert.ok(corpus)
  const scenario = 'rss-unmapped-categories-all-at-cap'
  registerScenarioContract(scenario, {
    seededRows: {
      rss_feed_item_unmapped_category_counts: corpus.counts,
    },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      {
        kind: 'usesIndexes',
        indexes: [
          'idx_rss_feed_item_unmapped_category_counts__rank',
          'idx_rss_feed_item_unmapped_category_counts__rejected_rank',
        ],
      },
      { kind: 'noSeqScan', relation: 'rss_feed_item_unmapped_category_counts' },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_unmapped_category_counts',
        max: 2 * (limit + 1),
        captureIndex: 0,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_unmapped_category_counts',
        max: 2 * (limit + 2),
      },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const first = await getUnmappedRssFeedItemCategories({ status: 'all', limit })
      assert.deepEqual(
        first.results.map(category => category.category_text),
        ranked.slice(0, limit),
      )
      assert.equal(first.results[7]?.rejected, true)
      assert.equal(first.page_info.has_next_page, true)
      assert.ok(first.page_info.end_cursor)
      const second = await getUnmappedRssFeedItemCategories({
        status: 'all',
        limit,
        after: first.page_info.end_cursor,
      })
      assert.deepEqual(
        second.results.map(category => category.category_text),
        ranked.slice(limit, limit * 2),
      )
      const deep = await getUnmappedRssFeedItemCategories({
        status: 'all',
        limit,
        after: encodeCursor({ score: 1, id: background[deepCursorIndex]! }),
      })
      assert.deepEqual(
        deep.results.map(category => category.category_text),
        background.slice(deepCursorIndex + 1, deepCursorIndex + 1 + limit),
      )
    },
    undefined,
    'getUnmappedRssFeedItemCategories',
    {
      exactCapturedNames: Array<string>(3).fill('getUnmappedRssFeedItemCategories'),
    },
  )
}
