import assert from 'node:assert/strict'
import type { TransactionQuery } from '@data-stores/psql'
import { upsertTestUrlRankingItems } from '@voucha/test-helpers/entities/url-ranking-batches'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { withRolledBackCapture } from './rollback-capture.mts'
import { seedUuid } from '../seed-data/common.mts'
import {
  TOP_URL_BATCH,
  TOP_URL_COUNT,
  TOP_URL_HOT,
  TOP_URL_INSERT_ITEM,
  topUrlHostId,
} from '../seed-data/top-url-ranking.mts'

export async function captureTopUrlInsertBatch(transaction: TransactionQuery): Promise<void> {
  const ids = Array.from({ length: TOP_URL_BATCH }, (_, index) =>
    seedUuid(TOP_URL_COUNT + index + 1, 'f3'),
  )
  registerScenarioContract('top-url-insert-batch', {
    expectations: [
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: TOP_URL_BATCH },
      { kind: 'maxFunctionCalls', function: 'fn_register_retained_rss_feed_item_batch', max: 1 },
      { kind: 'maxFunctionCalls', function: 'fn_register_retained_identity', max: 0 },
      { kind: 'maxFunctionCalls', function: 'fn_update_url_latest_published_at', max: 1 },
    ],
  })
  await runAndCapture(
    'top-url-insert-batch',
    () =>
      withRolledBackCapture(transaction, async () => {
        const before = await transaction<{ updates: number }>(
          `/* topUrlRanking.insertBatchBefore */ SELECT n_tup_upd::int AS updates
         FROM pg_stat_xact_user_tables WHERE relid = 'urls'::regclass`,
        )
        const { rows } = await transaction<{ id: string }>(
          `/* topUrlRanking.insertBatch */
         WITH inserted_guids AS (
           INSERT INTO rss_feed_item_guids (id, url_hostname_id, guid)
           SELECT id, $2::uuid, id::text FROM UNNEST($1::uuid[]) id RETURNING id
         )
         INSERT INTO rss_feed_items (id, url_id, data, gemini_embedding_2_content_sha256)
         SELECT id, $3::uuid, jsonb_build_object('title', 'Bulk top URL item',
           'isoDate', '2026-02-01T00:00:00Z'), sha256(id::text::bytea)
         FROM inserted_guids
         WHERE (SELECT fn_register_retained_rss_feed_item_batch($1::uuid[]))
         RETURNING id`,
          [ids, topUrlHostId(0), TOP_URL_HOT],
        )
        assert.deepEqual(rows.map(row => row.id).toSorted(), ids.toSorted())
        const stats = await transaction<{ updates: number; latest_published_at: Date }>(
          `/* topUrlRanking.insertBatchResult */
         SELECT stats.n_tup_upd::int AS updates, urls.latest_published_at
         FROM pg_stat_xact_user_tables stats JOIN urls ON urls.id = $1
         WHERE stats.relid = 'urls'::regclass`,
          [TOP_URL_HOT],
        )
        assert.equal((stats.rows[0]?.updates ?? 0) - (before.rows[0]?.updates ?? 0), 1)
        assert.equal(stats.rows[0]?.latest_published_at.toISOString(), '2026-02-01T00:00:00.000Z')
        // This GUID has no retained root. The second write relies on row registration.
        await upsertTestUrlRankingItems(
          [{ id: TOP_URL_INSERT_ITEM, urlId: TOP_URL_HOT, isoDate: '2026-02-01T00:00:00Z' }],
          transaction,
        )
      }),
    undefined,
    'topUrlRanking.insertBatch',
    { transaction },
  )
}
