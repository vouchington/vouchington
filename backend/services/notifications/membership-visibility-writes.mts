import { write } from '@data-stores/psql'
import type {
  ContentVisibilityCursor,
  ContentVisibilityPage,
} from './content-visibility-writes.mts'
import type { PostNotificationSnapshot } from './reconcile-post-snapshot.mts'
import { postRecipientCtes, postRecipientParameters } from './reconcile-post-writes.mts'
import { rssFeedItemMembershipRecipientCtes } from './reconcile-rss-feed-item-recipient-sql.mts'
import type { RssFeedItemSnapshot } from './reconcile-rss-feed-item-writes.mts'
import { getContentVisibilityPageLimit } from './work-limits.mts'

import { FIRST_RECIPIENT_UUID } from './reconcile-batches.mts'

type MembershipVisibilityInput = (
  | { kind: 'post'; post: PostNotificationSnapshot }
  | { kind: 'rss'; item: RssFeedItemSnapshot }
) & { after?: ContentVisibilityCursor }

/** Prune one raw publication-target page after rechecking its candidate users. */
export async function reconcileMembershipNotificationVisibility(
  input: MembershipVisibilityInput,
): Promise<ContentVisibilityPage> {
  const snapshot = input.kind === 'post' ? input.post : input.item
  if (!snapshot.is_content_eligible) return { updated: 0, pruned: 0 }

  const pageSize = getContentVisibilityPageLimit()
  const entityId = input.kind === 'post' ? input.post.id : input.item.rss_feed_item_id
  const publicationColumn =
    input.kind === 'post' ? 'publication_post_id' : 'publication_rss_feed_item_id'
  const liveColumn = input.kind === 'post' ? 'post_id' : 'rss_feed_item_id'
  const cursorOperator = input.after ? '>' : '>='
  const recipientCtes =
    input.kind === 'post' ? postRecipientCtes('membership') : rssFeedItemMembershipRecipientCtes
  const { rows } = await write<{ user_id: string; id: string; pruned: boolean }>(
    `/* pruneMembershipVisibilityTargetPage */
    WITH membership_targets AS MATERIALIZED (
      SELECT notification.user_id, notification.id
      FROM notifications notification
      -- Bound the complete publication prefix so its index also owns the requested order.
      WHERE notification.${publicationColumn} <= $1
        AND notification.user_id >= $2::uuid
        AND (notification.${publicationColumn}, notification.user_id, notification.id)
          ${cursorOperator} ($1::uuid, $2::uuid, $4::uuid)
      ORDER BY notification.${publicationColumn}, notification.user_id, notification.id
      LIMIT $3
    ),
    ${recipientCtes},
    pruned AS (
      UPDATE notifications notification
      SET deleted_at = CURRENT_TIMESTAMP,
          delete_reason = 'system_pruned'
      FROM membership_targets target
      -- Each singleton pair remains an index probe instead of hashing the full update target.
      WHERE notification.user_id = ANY (ARRAY[target.user_id])
        AND notification.id = ANY (ARRAY[target.id])
        AND notification.${liveColumn} = $1
        AND notification.delivery_type = 'subscription'
        AND notification.deleted_at IS NULL
        AND notification.read_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM recipients WHERE recipients.user_id = target.user_id
        )
      RETURNING notification.user_id, notification.id
    )
    SELECT target.user_id, target.id, pruned.id IS NOT NULL AS pruned
    FROM membership_targets target
    LEFT JOIN pruned USING (user_id, id)
    ORDER BY target.user_id, target.id`,
    [
      entityId,
      input.after?.userId ?? FIRST_RECIPIENT_UUID,
      pageSize,
      input.after?.notificationId ?? FIRST_RECIPIENT_UUID,
      ...(input.kind === 'post' ? postRecipientParameters(input.post) : []),
    ],
    { retryCheckout: false },
  )
  const pruned = rows.filter(row => row.pruned).length
  const last = rows.at(-1)
  return {
    updated: pruned,
    pruned,
    ...(rows.length === pageSize && last
      ? { nextCursor: { userId: last.user_id, notificationId: last.id } }
      : {}),
  }
}
