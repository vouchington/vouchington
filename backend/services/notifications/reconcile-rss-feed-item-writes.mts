import { write } from '@data-stores/psql'
import {
  FIRST_RECIPIENT_UUID,
  recipientScope,
  type RecipientBatchRow,
  type RecipientPage,
} from './reconcile-batches.mts'

export type RssFeedItemSnapshot = {
  rss_feed_item_id: string
  url: string
  deleted_at: Date | null
  is_content_eligible: boolean
}

export function rssFeedItemRecipientCtes(mode: 'first' | 'continuation' | 'membership'): string {
  const scope = recipientScope(mode)
  return `item AS (
    SELECT id,
      CASE
        WHEN isfinite(published_at) AND published_at >= TIMESTAMPTZ '1970-01-01' THEN published_at
        WHEN isfinite(created_at) THEN created_at
        ELSE CURRENT_TIMESTAMP
      END AS notification_at
    FROM rss_feed_items
    WHERE id = $1
  ), topic_matches AS (
    SELECT topic_id
    FROM rss_feed_item_categories
    WHERE rss_feed_item_id = $1 AND topic_id IS NOT NULL
    UNION
    SELECT object_id AS topic_id
    FROM relation__rss_feed_item__category__topic
    WHERE subject_id = $1 AND deleted_at IS NULL AND votes_score_net > 0
  ), recipients AS MATERIALIZED (
    SELECT user_id
    FROM (
      SELECT subscriber.user_id
      FROM rss_feed_item_sources src
      JOIN item ON item.id = src.rss_feed_item_id
      CROSS JOIN LATERAL (
        SELECT rel.subject_id AS user_id
        FROM relation__user__subscribe__rss_feed rel
        WHERE rel.object_id = src.rss_feed_id
          ${scope}
          AND rel.created_at <= item.notification_at
          AND (rel.deleted_at IS NULL OR rel.deleted_at > item.notification_at)
        ORDER BY rel.subject_id
        LIMIT $3
      ) subscriber
      WHERE src.rss_feed_item_id = $1
      UNION
      SELECT subscriber.user_id
      FROM topic_matches
      CROSS JOIN item
      CROSS JOIN LATERAL (
        SELECT rel.subject_id AS user_id
        FROM relation__user__subscribe_rss_feed_items__topic rel
        WHERE rel.object_id = topic_matches.topic_id
          ${scope}
          AND rel.created_at <= item.notification_at
          AND (rel.deleted_at IS NULL OR rel.deleted_at > item.notification_at)
        ORDER BY rel.subject_id
        LIMIT $3
      ) subscriber
    ) eligible
    ORDER BY user_id
    LIMIT $3
  )`
}

export async function insertRssFeedItemNotificationBatch(
  item: RssFeedItemSnapshot,
  page: RecipientPage,
): Promise<RecipientBatchRow[]> {
  if (!item.is_content_eligible) return []
  const { rows } = await write<RecipientBatchRow>(
    `/* insertRssFeedItemNotificationBatch */
    WITH ${rssFeedItemRecipientCtes(page.afterUserId === null ? 'first' : 'continuation')},
    restored AS (
      UPDATE notifications
      SET deleted_at = NULL,
          delete_reason = NULL,
          target_path = $4
      WHERE rss_feed_item_id = $1
        AND delivery_type = 'subscription'
        AND deleted_at IS NOT NULL
        AND delete_reason = 'system_pruned'
        AND user_id IN (SELECT user_id FROM recipients)
      RETURNING user_id, id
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
        FROM notifications
        WHERE rss_feed_item_id = $1
          AND user_id = recipients.user_id
          AND delivery_type = 'subscription'
          AND deleted_at IS NULL
      )
        AND NOT EXISTS (
          SELECT 1
          FROM notifications
          WHERE rss_feed_item_id = $1
            AND user_id = recipients.user_id
            AND delivery_type = 'subscription'
            AND delete_reason = 'user_deleted'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM restored
          WHERE restored.user_id = recipients.user_id
        )
      ORDER BY recipients.user_id
      ON CONFLICT (user_id, rss_feed_item_id)
        WHERE rss_feed_item_id IS NOT NULL AND deleted_at IS NULL AND delivery_type = 'subscription'
        DO NOTHING
      RETURNING user_id, id
    )
    SELECT recipients.user_id, created.id
    FROM recipients
    LEFT JOIN created USING (user_id)
    ORDER BY recipients.user_id
  `,
    [item.rss_feed_item_id, page.afterUserId ?? FIRST_RECIPIENT_UUID, page.limit, item.url],
    { retryCheckout: false },
  )
  return rows
}
