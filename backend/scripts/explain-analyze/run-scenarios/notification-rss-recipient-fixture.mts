import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { seedUuid } from '../seed-data/common.mts'

export function rssRecipientFixture(
  itemId: string,
  recipients: readonly string[],
  batchSize: number,
) {
  // Exercise both paths in every write, including all three historical batches.
  const pruned = recipients.filter((_, index) => index % batchSize < 3)
  const ids = pruned.map((_, index) => seedUuid(index, 'ff'))
  async function seedPruned(): Promise<void> {
    await write(sql`/* seedPrunedRssRecipients */
      INSERT INTO notifications (user_id, id, entity_type, kind, rss_feed_item_id, delivery_type,
        deleted_at, delete_reason, target_path)
      SELECT user_id, id, 'rss_feed_item', 'rss_item_new', ${itemId}, 'subscription',
        CURRENT_TIMESTAMP, 'system_pruned', '/rss-feed-items/seed-notification-visibility'
      FROM UNNEST(${pruned}::uuid[], ${ids}::uuid[]) AS targets(user_id, id)`)
  }

  async function assertReconciled(): Promise<void> {
    const { rows } = await write<{
      user_id: string
      id: string
    }>(sql`/* readReconciledRssRecipients */
      SELECT user_id, id FROM notifications
      WHERE rss_feed_item_id = ${itemId} AND user_id = ANY(${recipients}::uuid[])
        AND delivery_type = 'subscription' AND deleted_at IS NULL AND delete_reason IS NULL
      ORDER BY user_id`)
    assert.deepEqual(
      rows.map(row => row.user_id),
      recipients,
    )
    const active = new Map(rows.map(row => [row.user_id, row.id]))
    assert.deepEqual(
      pruned.map(userId => active.get(userId)),
      ids,
    )
  }
  return { seedPruned, assertReconciled, expectedCreated: recipients.length - pruned.length }
}
