import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'
import { seedUuidAtTimestamp } from '../seed-data/common.mts'
import {
  TOP_URL_BATCH,
  TOP_URL_FEED,
  TOP_URL_HOT,
  TOP_URL_INSERT_ITEM,
  TOP_URL_MOVE_TARGET,
  topUrlOldItemId,
} from '../seed-data/top-url-ranking.mts'

/** Exercise both trigger entry points with real writes, then restore the fixture by rollback. */
export async function captureTopUrlWrites(transaction: TransactionQuery): Promise<void> {
  await captureTopUrlMoveAndDelete(transaction)
  registerScenarioContract('top-url-insert-later-item', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 1 },
      { kind: 'maxFunctionCalls', function: 'fn_update_url_latest_published_at', max: 1 },
      { kind: 'usesIndexes', indexes: ['urls_pkey'], queryContains: 'topUrlRanking.insertLatest' },
      { kind: 'maxProcessedRows', relation: 'urls', max: 1 },
    ],
  })
  await runAndCapture(
    'top-url-insert-later-item',
    () =>
      withRolledBackCapture(transaction, async () => {
        const inserted = await transaction<{ id: string }>(
          `/* topUrlRanking.insertLater */ INSERT INTO rss_feed_items
       (id, url_id, data, gemini_embedding_2_content_sha256)
       VALUES ($1, $2, jsonb_build_object('title', 'Later top URL item',
         'isoDate', '2026-02-01T00:00:00Z'), decode(repeat('c3', 32), 'hex'))
       RETURNING id`,
          [TOP_URL_INSERT_ITEM, TOP_URL_HOT],
        )
        assert.equal(inserted.rows.length, 1)
        const { rows } = await transaction<{ latest_published_at: Date }>(
          `/* topUrlRanking.insertLatest */ SELECT latest_published_at FROM urls WHERE id = $1`,
          [TOP_URL_HOT],
        )
        assert.equal(rows[0]?.latest_published_at.toISOString(), '2026-02-01T00:00:00.000Z')
      }),
    undefined,
    ['topUrlRanking.insertLater', 'topUrlRanking.insertLatest'],
    { transaction },
  )

  registerScenarioContract('top-url-feed-move', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feeds', max: 2 },
      { kind: 'maxFunctionCalls', function: 'fn_update_url_feed_rank', max: 1 },
      { kind: 'usesIndexes', indexes: ['urls_pkey'], queryContains: 'topUrlRanking.feedRanks' },
      { kind: 'maxProcessedRows', relation: 'urls', max: 2 },
    ],
  })
  await runAndCapture(
    'top-url-feed-move',
    () =>
      withRolledBackCapture(transaction, async () => {
        const moved = await transaction<{ id: string }>(
          `/* topUrlRanking.feedMove */ UPDATE rss_feeds SET rss_feed_url_id = $1
       WHERE id = $2 AND rss_feed_url_id = $3 AND is_enabled
         AND deleted_at IS NULL RETURNING id`,
          [TOP_URL_HOT, TOP_URL_FEED, TOP_URL_MOVE_TARGET],
        )
        assert.equal(moved.rows.length, 1)
        const { rows } = await transaction<{ id: string; feed_rank: number }>(
          `/* topUrlRanking.feedRanks */ SELECT id, feed_rank FROM urls
       WHERE id = ANY($1::uuid[]) ORDER BY id`,
          [[TOP_URL_MOVE_TARGET, TOP_URL_HOT]],
        )
        assert.equal(rows.length, 2)
        assert.equal(rows.find(row => row.id === TOP_URL_MOVE_TARGET)?.feed_rank, 1)
        assert.equal(rows.find(row => row.id === TOP_URL_HOT)?.feed_rank, 0)
      }),
    undefined,
    ['topUrlRanking.feedMove', 'topUrlRanking.feedRanks'],
    { transaction },
  )
}

async function captureTopUrlMoveAndDelete(transaction: TransactionQuery): Promise<void> {
  const first = topUrlOldItemId(2002, 0)
  const end = seedUuidAtTimestamp(Date.UTC(2002, 1, 1), 0)
  const itemIds = Array.from({ length: TOP_URL_BATCH }, (_, index) => topUrlOldItemId(2002, index))
  registerScenarioContract('top-url-move-batch', {
    expectations: [
      // ModifyTable RETURNING and its source scan each report the same bounded batch.
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: TOP_URL_BATCH * 2 },
      {
        kind: 'maxFunctionCalls',
        function: 'fn_update_url_latest_published_at',
        max: 1,
      },
    ],
  })
  await runAndCapture(
    'top-url-move-batch',
    () =>
      withRolledBackCapture(transaction, async () => {
        const result = await transaction<{ id: string }>(
          `/* topUrlRanking.move */ UPDATE rss_feed_items SET url_id = $4
       WHERE id >= $1 AND id < $2 AND id = ANY($3::uuid[])
         AND url_id = $5 RETURNING id`,
          [first, end, itemIds, TOP_URL_MOVE_TARGET, TOP_URL_HOT],
        )
        assert.equal(result.rows.length, TOP_URL_BATCH)
      }),
    undefined,
    'topUrlRanking.move',
    { transaction },
  )
  registerScenarioContract('top-url-delete-batch', {
    expectations: [
      // ModifyTable RETURNING and its source scan each report the same bounded batch.
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: TOP_URL_BATCH * 2 },
      {
        kind: 'maxFunctionCalls',
        function: 'fn_update_url_latest_published_at',
        max: 1,
      },
    ],
  })
  await runAndCapture(
    'top-url-delete-batch',
    () =>
      withRolledBackCapture(transaction, async () => {
        const result = await transaction<{ id: string }>(
          `/* topUrlRanking.delete */ DELETE FROM rss_feed_items
       WHERE id >= $1 AND id < $2 AND id = ANY($3::uuid[])
         AND url_id = $4 RETURNING id`,
          [first, end, itemIds, TOP_URL_HOT],
        )
        assert.equal(result.rows.length, TOP_URL_BATCH)
      }),
    undefined,
    'topUrlRanking.delete',
    { transaction },
  )
}
