import { beginTransaction } from '@data-stores/psql'
import {
  FOLLOWER_DISTRIBUTION_SEED_COUNT,
  postSeedTimestampMs,
  seedUuid,
  seedUuidAtTimestamp,
} from './common.mts'

export const HELD_PRUNED_SEND_COUNT = 100

export function heldPrunedSendId(index: number): string {
  return seedUuidAtTimestamp(postSeedTimestampMs(0) - 1_000, 660_000 + index)
}

/** Four failed-but-delivered actions per sender, amid a substantial unrelated sender cohort. */
export async function seedFollowerDistributions(): Promise<void> {
  await using transaction = await beginTransaction()
  const { rows } = await transaction<{ id: string }>(
    `/* seedExplainData */ SELECT id FROM rss_feed_items ORDER BY id LIMIT 1`,
  )
  const itemId = rows[0]?.id
  if (!itemId) throw new Error('Follower distribution seed requires RSS items')
  const actions = ['post_share', 'post_send', 'rss_feed_item_share', 'rss_feed_item_send']
  for (let offset = 0; offset < FOLLOWER_DISTRIBUTION_SEED_COUNT; offset += 500) {
    const ids = Array.from({ length: 500 }, (_, i) =>
      seedUuidAtTimestamp(postSeedTimestampMs(0), 600_000 + offset + i),
    )
    const senders = ids.map((_, i) => seedUuid(Math.floor((offset + i) / 4), '01'))
    const actionBatch = ids.map((_, i) => actions[(offset + i) % 4])
    await transaction(
      `/* seedExplainData */ INSERT INTO follower_distributions
        (id, sender_user_id, action, audience, post_id, rss_feed_item_id, failed_at)
       SELECT id, sender, action, CASE WHEN action = 'post_send' THEN 'selected_followers' ELSE 'all_followers' END::follower_distribution_audiences,
         CASE WHEN action IN ('post_share', 'post_send') THEN $4::uuid END,
         CASE WHEN action IN ('rss_feed_item_share', 'rss_feed_item_send') THEN $5::uuid END,
         CURRENT_TIMESTAMP
       FROM UNNEST($1::uuid[], $2::uuid[], $3::follower_distribution_actions[]) AS s(id, sender, action)
       ON CONFLICT DO NOTHING`,
      [ids, senders, actionBatch, seedUuid(0, '05'), itemId],
    )
    await transaction(
      `/* seedExplainData */ INSERT INTO follower_distribution_deliveries
        (distribution_id, recipient_user_id, delivery_id)
       SELECT id, $2::uuid, id FROM UNNEST($1::uuid[]) AS s(id)
       ON CONFLICT DO NOTHING`,
      [ids, seedUuid(19_999, '01')],
    )
    await transaction(
      `/* seedExplainData */ INSERT INTO follower_distribution_selected_recipients
         (distribution_id, recipient_user_id)
       SELECT id, $2::uuid FROM unnest($1::uuid[]) AS id ON CONFLICT DO NOTHING`,
      [ids.filter((_, i) => actionBatch[i] === 'post_send'), seedUuid(19_999, '01')],
    )
  }
  // Two wide parents exercise a full delivery page and a partial delivery page
  // that spends the rest of its budget on selected recipients.
  const recipients = Array.from({ length: 2_000 }, (_, i) => seedUuid(i, '01'))
  await transaction(
    `/* seedExplainData */ INSERT INTO follower_distribution_deliveries
       (distribution_id, recipient_user_id)
     SELECT $1, recipient FROM unnest($2::uuid[]) AS recipient ON CONFLICT DO NOTHING`,
    [seedUuidAtTimestamp(postSeedTimestampMs(0), 600_000), recipients],
  )
  await transaction(
    `/* seedExplainData */ INSERT INTO follower_distribution_selected_recipients
       (distribution_id, recipient_user_id)
     SELECT $1, recipient FROM unnest($2::uuid[]) AS recipient ON CONFLICT DO NOTHING`,
    [seedUuidAtTimestamp(postSeedTimestampMs(0), 600_001), recipients.slice(0, 99)],
  )
  // A profile with a deep public history and no per-recipient deliveries.
  const history = Array.from({ length: 1000 }, (_, index) => seedUuid(index + 1000, '05'))
  await transaction(
    `/* seedExplainData */ INSERT INTO follower_distributions
      (id, sender_user_id, action, audience, post_id, completed_at)
     SELECT id, $1, 'post_share', 'all_followers', post_id, CURRENT_TIMESTAMP
     FROM unnest($2::uuid[], $3::uuid[]) AS history(id, post_id)
     ON CONFLICT DO NOTHING`,
    [
      seedUuid(10_000, '01'),
      history.map((_, index) => seedUuidAtTimestamp(postSeedTimestampMs(index), 650_000 + index)),
      history,
    ],
  )
  // In descending order, 49 sends precede the newest share and 49 withdrawn
  // shares separate it from the older one. Both profile probes must skip them.
  const mixed = Array.from({ length: 100 }, (_, index) =>
    seedUuidAtTimestamp(postSeedTimestampMs(0) + 1_000, 670_000 + index),
  )
  await transaction(
    `/* seedExplainData */ INSERT INTO follower_distributions
      (id, sender_user_id, action, audience, post_id, completed_at, deleted_at)
     SELECT id, $1,
       CASE WHEN n > 51 THEN 'post_send' ELSE 'post_share' END::follower_distribution_actions,
       'all_followers', $2, CURRENT_TIMESTAMP,
       CASE WHEN n BETWEEN 2 AND 50 THEN CURRENT_TIMESTAMP END
     FROM unnest($3::uuid[]) WITH ORDINALITY AS mixed(id, n)
     ON CONFLICT DO NOTHING`,
    [seedUuid(10_002, '01'), history[0], mixed],
  )
  // Sends whose notes a pruned notification still holds. They sort before the bulk
  // distributions, so each retention run walks past them.
  const held = Array.from({ length: HELD_PRUNED_SEND_COUNT }, (_, index) => heldPrunedSendId(index))
  const holder = seedUuid(19_998, '01')
  const sender = seedUuid(10_001, '01')
  await transaction(
    `/* seedExplainData */ INSERT INTO follower_distributions
      (id, sender_user_id, action, audience, post_id, note, completed_at)
     SELECT id, $1, 'post_send', 'all_followers', $2, 'Seeded note', CURRENT_TIMESTAMP
     FROM unnest($3::uuid[]) AS held(id) ON CONFLICT DO NOTHING`,
    [sender, seedUuid(0, '05'), held],
  )
  await transaction(
    `/* seedExplainData */ INSERT INTO follower_distribution_deliveries
       (distribution_id, recipient_user_id, delivery_id)
     SELECT id, $1, id FROM unnest($2::uuid[]) AS held(id) ON CONFLICT DO NOTHING`,
    [holder, held],
  )
  await transaction(
    `/* seedExplainData */ INSERT INTO notifications
       (user_id, id, entity_type, kind, post_id, delivery_type, sent_by_id, target_path,
        deleted_at, delete_reason)
     SELECT $1, id, 'post', 'post_manual_send', $2, 'manual_send', $3, '/posts/explain-held',
       CURRENT_TIMESTAMP, 'system_pruned'
     FROM unnest($4::uuid[]) AS held(id) ON CONFLICT DO NOTHING`,
    [holder, seedUuid(0, '05'), sender, held],
  )
  await transaction.commit()
}
