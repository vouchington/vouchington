import { write } from '@data-stores/psql'
import {
  FIRST_RECIPIENT_UUID,
  recipientScope,
  type RecipientBatchRow,
  type RecipientPage,
} from './reconcile-batches.mts'
import type { PostNotificationSnapshot } from './reconcile-post-snapshot.mts'
import { POST_NOTIFICATION_RECIPIENT_VISIBILITY } from './reconcile-post-recipient-visibility.mts'
import { postNotificationRecipientCommunityVisibility } from './reconcile-post-recipient-community-visibility.mts'
import { getPostPagePath } from '@ts-shared/utils/post-paths'

/** Both writers bind the entity, cursor, limit, and write-specific value before the post fields. */
export function postRecipientParameters(post: PostNotificationSnapshot) {
  return [
    post.parent_post_id,
    post.post_type,
    post.created_at,
    post.created_by_id,
    post.is_anonymous,
    post.clearance_status,
    post.root_created_by_id,
    post.root_privacy,
    post.root_broadcast,
  ]
}

export function postRecipientCtes(mode: 'first' | 'continuation' | 'membership'): string {
  const scope = recipientScope(mode)
  const eligibleSubscriber = `
    ${scope}
    AND ($8::uuid IS NULL OR rel.subject_id <> $8)
    AND rel.created_at <= $7
    AND (rel.deleted_at IS NULL OR rel.deleted_at > $7)
    AND ${POST_NOTIFICATION_RECIPIENT_VISIBILITY}
    AND ${postNotificationRecipientCommunityVisibility(mode !== 'membership')}
  `
  return `post_topics AS (
    SELECT post_topic.object_id AS topic_id
    FROM relation__post__category__topic post_topic
    WHERE post_topic.subject_id = $1
      AND post_topic.deleted_at IS NULL
      AND post_topic.votes_score_net > 0
      AND $10 = 'approve'
    UNION
    SELECT alias.topic_id
    FROM relation__post__category__topic_alias post_alias
    JOIN topic_aliases alias ON alias.id = post_alias.object_id
    JOIN topics topic ON topic.id = alias.topic_id AND topic.deleted_at IS NULL
    WHERE post_alias.subject_id = $1
      AND post_alias.deleted_at IS NULL
      AND post_alias.votes_score_net > 0
      AND $10 = 'approve'
    UNION
    SELECT experience_topic.topic_id
    FROM post_experience_topics experience_topic
    JOIN topics topic ON topic.id = experience_topic.topic_id AND topic.deleted_at IS NULL
    WHERE experience_topic.post_id = $1
      AND $6 = 'experience'
      AND $10 = 'approve'
  ), recipients AS MATERIALIZED (
    SELECT user_id
    FROM (
      (SELECT rel.subject_id AS user_id
      FROM relation__user__subscribe__post rel
      WHERE rel.object_id = $5 AND $6 = 'comment'
        ${eligibleSubscriber}
      ORDER BY rel.subject_id
      LIMIT $3)
      UNION
      (SELECT rel.subject_id AS user_id
      FROM relation__user__subscribe__user rel
      WHERE rel.object_id = $8 AND $6 <> 'comment' AND NOT $9::boolean
        ${eligibleSubscriber}
      ORDER BY rel.subject_id
      LIMIT $3)
      UNION
      SELECT subscriber.user_id
      FROM posts follow_up
      CROSS JOIN LATERAL (
        SELECT rel.subject_id AS user_id
        FROM relation__user__subscribe__experience_series rel
        WHERE rel.object_id = follow_up.experience_series_id
          ${eligibleSubscriber}
        ORDER BY rel.subject_id
        LIMIT $3
      ) subscriber
      WHERE follow_up.id = $1 AND $6 = 'experience'
        AND follow_up.id > follow_up.experience_series_id
      UNION
      SELECT subscriber.user_id
      FROM post_topics
      CROSS JOIN LATERAL (
        SELECT rel.subject_id AS user_id
        FROM relation__user__subscribe_posts__topic rel
        WHERE rel.object_id = post_topics.topic_id
          ${eligibleSubscriber}
        ORDER BY rel.subject_id
        LIMIT $3
      ) subscriber
    ) eligible
    ORDER BY user_id
    LIMIT $3
  )`
}

export async function insertPostNotificationBatch(
  post: PostNotificationSnapshot,
  page: RecipientPage,
): Promise<RecipientBatchRow[]> {
  if (!post.is_content_eligible) return []
  const targetPath =
    post.post_type === 'comment'
      ? `${getPostPagePath(post.root_post_type ?? 'discussion', post.root_slug ?? post.root_post_id ?? post.id)}/comment/${post.id}`
      : getPostPagePath(post.post_type, post.slug ?? post.id)

  const { rows } = await write<RecipientBatchRow>(
    `/* insertPostNotificationBatch */
    WITH ${postRecipientCtes(page.afterUserId === null ? 'first' : 'continuation')},
    restored AS (
      UPDATE notifications
      SET deleted_at = NULL,
          delete_reason = NULL,
          target_path = $4
      WHERE post_id = $1
        AND delivery_type = 'subscription'
        AND (kind <> 'post_removed' OR event_key IS NULL)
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
        post_id,
        target_path
      )
      SELECT
        recipients.user_id,
        'post',
        (CASE WHEN $6 = 'comment' THEN 'post_reply' ELSE 'post_new' END)::notification_kinds,
        $1,
        $4
      FROM recipients
      WHERE NOT EXISTS (
        SELECT 1
        FROM notifications
        WHERE post_id = $1
          AND user_id = recipients.user_id
          AND delivery_type = 'subscription'
          AND (kind <> 'post_removed' OR event_key IS NULL)
          AND deleted_at IS NULL
      )
        AND NOT EXISTS (
          SELECT 1
          FROM notifications
          WHERE post_id = $1
            AND user_id = recipients.user_id
            AND delivery_type = 'subscription'
            AND (kind <> 'post_removed' OR event_key IS NULL)
            AND delete_reason = 'user_deleted'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM restored
          WHERE restored.user_id = recipients.user_id
        )
      ORDER BY recipients.user_id
      ON CONFLICT (user_id, post_id)
        WHERE post_id IS NOT NULL AND deleted_at IS NULL AND delivery_type = 'subscription'
          AND (kind <> 'post_removed' OR event_key IS NULL)
        DO NOTHING
      RETURNING user_id, id
    )
    SELECT recipients.user_id, created.id
    FROM recipients
    LEFT JOIN created USING (user_id)
    ORDER BY recipients.user_id
  `,
    [
      post.id,
      page.afterUserId ?? FIRST_RECIPIENT_UUID,
      page.limit,
      targetPath,
      ...postRecipientParameters(post),
    ],
    { retryCheckout: false },
  )
  return rows
}
