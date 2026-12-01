import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { write } from '@data-stores/psql'
import { encodeCursor } from '@modules/pagination'
import { getUnmappedRssFeedItemCategories } from '@services/rss-feed-items/unmapped-categories'
import sql from 'sql-template-strings'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { captureAllCategories } from './rss-unmapped-category-all-capacity.mts'

const COUNT_ONE_ROWS = 5_000
const COUNT_TWO_ROWS = 750
const REJECTED_RUN_ROWS = 2_000

export async function runRssUnmappedCategoryCapacityScenario(): Promise<void> {
  const limit = 100
  const cohort = `explain-unmapped-${randomUUID()}`
  const ranked = Array.from(
    { length: 2 * limit + 2 },
    (_, index) => `${cohort}-ranked-${String(index).padStart(3, '0')}`,
  )
  const background = Array.from(
    { length: 7_000 },
    (_, index) => `${cohort}-background-${String(index).padStart(4, '0')}`,
  )
  const categories = [...ranked, ...background]
  try {
    await capturePendingCategories(limit, ranked, background, categories)
    await captureAllCategories(limit, ranked, background)
  } finally {
    const { rows } = await write<{ id: string }>(sql`/* readExplainUnmappedCategoryIdentities */
      SELECT id FROM rss_category_identities WHERE category_text = ANY(${categories}::text[])`)
    const ids = rows.map(row => row.id)
    await write(sql`/* cleanupExplainUnmappedCategoryCounts */
      DELETE FROM rss_feed_item_unmapped_category_counts WHERE category_identity_id = ANY(${ids}::uuid[])`)
    await write(sql`/* cleanupExplainUnmappedCategoryIdentities */
      DELETE FROM rss_category_identities WHERE id = ANY(${ids}::uuid[])`)
  }
}

async function capturePendingCategories(
  limit: number,
  ranked: string[],
  background: string[],
  categories: string[],
): Promise<void> {
  const rejectedBackgroundCount = 500
  const deepCursorIndex = 1_500
  const rejectedRunCursorIndex = deepCursorIndex + limit + 1
  const rejectedRunStart = rejectedRunCursorIndex + 1
  const rejectedRunEnd = rejectedRunStart + REJECTED_RUN_ROWS
  const rejectedCategories = [
    ranked[7]!,
    ...background.slice(0, rejectedBackgroundCount),
    ...background.slice(rejectedRunStart, rejectedRunEnd),
  ]
  await write(sql`/* seedExplainUnmappedCategoryCounts */
    WITH identities AS (
      INSERT INTO rss_category_identities (category_text)
      SELECT category_text FROM unnest(${categories}::text[]) AS source(category_text)
      RETURNING id, category_text
    )
    INSERT INTO rss_feed_item_unmapped_category_counts (category_identity_id, category_text, item_count, rejected_at)
    SELECT identity.id, identity.category_text, CASE
      WHEN fixture.ordinal <= ${ranked.length} THEN 2000
      WHEN fixture.ordinal <= ${ranked.length + COUNT_ONE_ROWS} THEN 1
      WHEN fixture.ordinal <= ${ranked.length + COUNT_ONE_ROWS + COUNT_TWO_ROWS} THEN 2
      ELSE 3 + fixture.ordinal % 498 END,
      CASE WHEN identity.category_text = ANY(${rejectedCategories}::text[]) THEN CURRENT_TIMESTAMP END
    FROM identities identity
    JOIN unnest(${categories}::text[]) WITH ORDINALITY AS fixture(category_text, ordinal)
      USING (category_text)`)
  await write(
    '/* analyzeExplainUnmappedCategoryCounts */ ANALYZE rss_feed_item_unmapped_category_counts',
  )
  const {
    rows: [corpus],
  } = await write<{ counts: number }>(sql`/* countExplainUnmappedCategoryCorpus */
    SELECT count(*)::int AS counts FROM rss_feed_item_unmapped_category_counts`)
  assert.ok(corpus)
  const expected = ranked.filter((_, index) => index !== 7)
  const deepCursorCategory = background[deepCursorIndex]!
  const scenario = 'rss-unmapped-categories-at-cap'
  registerScenarioContract(scenario, {
    seededRows: {
      rss_feed_item_unmapped_category_counts: corpus.counts,
    },
    expectations: [
      { kind: 'queryBinds', token: 'LIMIT' },
      {
        kind: 'usesIndexes',
        indexes: ['idx_rss_feed_item_unmapped_category_counts__rank'],
        noSort: true,
      },
      { kind: 'noSeqScan', relation: 'rss_feed_item_unmapped_category_counts' },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_unmapped_category_counts',
        max: limit + 1,
        captureIndex: 0,
      },
      {
        kind: 'maxProcessedRows',
        relation: 'rss_feed_item_unmapped_category_counts',
        max: limit + 2,
      },
      { kind: 'custom', name: 'rssPendingCategoryRank' },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const first = await getUnmappedRssFeedItemCategories({ status: 'pending', limit })
      assert.deepEqual(
        first.results.map(category => category.category_text),
        expected.slice(0, limit),
      )
      assert.equal(first.page_info.has_next_page, true)
      assert.ok(first.page_info.end_cursor)
      const second = await getUnmappedRssFeedItemCategories({
        status: 'pending',
        limit,
        after: first.page_info.end_cursor,
      })
      assert.deepEqual(
        second.results.map(category => category.category_text),
        expected.slice(limit, limit * 2),
      )
      assert.equal(second.page_info.has_next_page, true)
      assert.ok(second.page_info.end_cursor)
      const deep = await getUnmappedRssFeedItemCategories({
        status: 'pending',
        limit,
        after: encodeCursor({ score: 1, id: deepCursorCategory }),
      })
      assert.deepEqual(
        deep.results,
        background.slice(deepCursorIndex + 1, deepCursorIndex + 1 + limit).map(category_text => ({
          category_text,
          item_count: 1,
          rejected: false,
        })),
      )
      assert.equal(deep.page_info.has_next_page, true)
      assert.ok(deep.page_info.end_cursor)
      const afterRejectedRun = await getUnmappedRssFeedItemCategories({
        status: 'pending',
        limit,
        after: encodeCursor({ score: 1, id: background[rejectedRunCursorIndex]! }),
      })
      assert.deepEqual(
        afterRejectedRun.results,
        background.slice(rejectedRunEnd, rejectedRunEnd + limit).map(category_text => ({
          category_text,
          item_count: 1,
          rejected: false,
        })),
      )
      assert.equal(afterRejectedRun.page_info.has_next_page, true)
      assert.equal(
        afterRejectedRun.page_info.end_cursor,
        encodeCursor({ score: 1, id: background[rejectedRunEnd + limit - 1]! }),
      )
    },
    undefined,
    'getUnmappedRssFeedItemCategories',
    {
      exactCapturedNames: Array<string>(4).fill('getUnmappedRssFeedItemCategories'),
    },
  )
}
