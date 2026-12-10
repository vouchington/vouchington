export const rssRecipientSources = `item AS (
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
    UNION ALL
    SELECT object_id AS topic_id
    FROM relation__rss_feed_item__category__topic
    WHERE subject_id = $1 AND deleted_at IS NULL AND votes_score_net > 0
  )`

export const rssSubscriptionWindow = `rel.created_at <= item.notification_at
          AND (rel.deleted_at IS NULL OR rel.deleted_at > item.notification_at)`

// Only each source group's first page of distinct IDs can contribute to the merged page.
const selectFeedSubscribers = `(SELECT DISTINCT subscriber.user_id
      FROM rss_feed_item_sources src
      JOIN item ON item.id = src.rss_feed_item_id
      CROSS JOIN LATERAL (
        SELECT rel.subject_id AS user_id
        FROM relation__user__subscribe__rss_feed rel
        WHERE rel.object_id = src.rss_feed_id
          `
const selectTopicSubscribers = `
          AND ${rssSubscriptionWindow}
        ORDER BY rel.subject_id
        LIMIT $3
      ) subscriber
      WHERE src.rss_feed_item_id = $1
      ORDER BY user_id
      LIMIT $3)
      UNION
      (SELECT DISTINCT subscriber.user_id
      FROM topic_matches
      CROSS JOIN item
      CROSS JOIN LATERAL (
        SELECT rel.subject_id AS user_id
        FROM relation__user__subscribe_rss_feed_items__topic rel
        WHERE rel.object_id = topic_matches.topic_id
          `
const finishRecipientPage = `
          AND ${rssSubscriptionWindow}
        ORDER BY rel.subject_id
        LIMIT $3
      ) subscriber
      ORDER BY user_id
      LIMIT $3)
    ORDER BY user_id
    LIMIT $3`

const pageRecipientScope = `AND rel.subject_id >= (
            SELECT COALESCE(after_user_id, first_user_id) FROM recipient_page_bounds
          )
          AND rel.subject_id IS DISTINCT FROM (
            SELECT after_user_id FROM recipient_page_bounds
          )`
const membershipRecipientScope =
  'AND rel.subject_id = ANY(ARRAY(SELECT user_id FROM membership_targets))'

export const rssFeedItemPageRecipientCtes = `${rssRecipientSources}, recipients AS (
  ${selectFeedSubscribers}${pageRecipientScope}${selectTopicSubscribers}${pageRecipientScope}${finishRecipientPage}
)`
export const rssFeedItemMembershipRecipientCtes = `${rssRecipientSources}, recipients AS MATERIALIZED (
  ${selectFeedSubscribers}${membershipRecipientScope}${selectTopicSubscribers}${membershipRecipientScope}${finishRecipientPage}
)`
