import { write } from '@data-stores/psql'
import type { RecipientBatchRow } from './reconcile-batches.mts'
import {
  rssRecipientSources,
  rssSubscriptionWindow,
} from './reconcile-rss-feed-item-recipient-sql.mts'

export type RssFeedItemSnapshot = {
  rss_feed_item_id: string
  url: string
  deleted_at: Date | null
  is_content_eligible: boolean
}

export async function insertRssFeedItemNotificationBatch(
  item: { rss_feed_item_id: string; url: string },
  recipientIds: string[],
): Promise<RecipientBatchRow[]> {
  if (recipientIds.length === 0) return []
  const { rows } = await write<RecipientBatchRow>(
    `/* insertRssFeedItemNotificationBatch */
    WITH ${rssRecipientSources}, recipients AS (
      -- Recheck each selected user through a subscription key even when one source owns most rows.
        (SELECT DISTINCT subscriber.user_id
        FROM rss_feed_item_sources src
        JOIN item ON item.id = src.rss_feed_item_id
        CROSS JOIN LATERAL (
          SELECT subscribed.user_id
          FROM UNNEST($2::uuid[]) candidate(user_id)
          CROSS JOIN LATERAL (
            SELECT rel.subject_id AS user_id
            FROM relation__user__subscribe__rss_feed rel
            WHERE rel.object_id = src.rss_feed_id
              AND rel.subject_id = candidate.user_id
              AND ${rssSubscriptionWindow}
            LIMIT 1
          ) subscribed
        ) subscriber
        WHERE src.rss_feed_item_id = $1
        ORDER BY user_id
        LIMIT $3)
        UNION
        (SELECT DISTINCT subscriber.user_id
        FROM topic_matches
        CROSS JOIN item
        CROSS JOIN LATERAL (
          SELECT subscribed.user_id
          FROM UNNEST($2::uuid[]) candidate(user_id)
          CROSS JOIN LATERAL (
            SELECT rel.subject_id AS user_id
            FROM relation__user__subscribe_rss_feed_items__topic rel
            WHERE rel.object_id = topic_matches.topic_id
              AND rel.subject_id = candidate.user_id
              AND ${rssSubscriptionWindow}
            LIMIT 1
          ) subscribed
        ) subscriber
        ORDER BY user_id
        LIMIT $3)
      ORDER BY user_id
      LIMIT $3
    ),
    restoration_targets AS MATERIALIZED (
      SELECT DISTINCT ON (user_id) user_id, id
      FROM notifications
      WHERE rss_feed_item_id = $1
        AND user_id = ANY(ARRAY(SELECT user_id FROM recipients))
        AND delivery_type = 'subscription'
        AND deleted_at IS NOT NULL
        AND delete_reason = 'system_pruned'
      ORDER BY user_id, id DESC
      LIMIT $3
    ),
    restored AS (
      UPDATE notifications AS notification
      SET deleted_at = NULL,
          delete_reason = NULL,
          target_path = $4
      FROM restoration_targets target
      -- The primary key drives the update. Recheck the live target and pruning state on that row.
      WHERE notification.user_id = ANY(ARRAY[target.user_id])
        AND notification.id = ANY(ARRAY[target.id])
        AND notification.rss_feed_item_id IS NOT DISTINCT FROM $1::uuid
        AND notification.delivery_type = 'subscription'
        AND notification.deleted_at IS NOT NULL
        AND notification.delete_reason = 'system_pruned'
      RETURNING notification.user_id, notification.id
    ),
    existing_notifications AS MATERIALIZED (
      SELECT DISTINCT user_id
      FROM notifications
      WHERE rss_feed_item_id = $1
        AND user_id = ANY($2::uuid[])
        AND delivery_type = 'subscription'
        AND (deleted_at IS NULL OR delete_reason = 'user_deleted')
      ORDER BY user_id
      LIMIT $3
    ),
    created AS (
      INSERT INTO notifications (
        user_id,
        entity_type,
        kind,
        rss_feed_item_id,
        target_path
      )
      SELECT
        recipients.user_id,
        'rss_feed_item',
        'rss_item_new',
        $1,
        $4
      FROM recipients
      WHERE NOT EXISTS (
          SELECT 1
          FROM existing_notifications
          WHERE existing_notifications.user_id = recipients.user_id
        )
        AND NOT EXISTS (
          SELECT 1
          FROM restored
          WHERE restored.user_id = recipients.user_id
        )
      ORDER BY recipients.user_id
      ON CONFLICT (user_id, rss_feed_item_id)
        WHERE ((rss_feed_item_id IS NOT NULL) AND (deleted_at IS NULL)
          AND (delivery_type = 'subscription'::notification_delivery_types))
        DO NOTHING
      RETURNING user_id, id
    )
    -- Advance through the selected page even when a candidate loses eligibility before its write.
    SELECT batch.user_id, created.id
    FROM UNNEST($2::uuid[]) batch(user_id)
    LEFT JOIN created USING (user_id)
    ORDER BY batch.user_id
    LIMIT $3
  `,
    [item.rss_feed_item_id, recipientIds, recipientIds.length, item.url],
    { retryCheckout: false },
  )
  return rows
}
