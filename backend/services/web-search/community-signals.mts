import type { BasicUser } from '@services/users/types'
import { blockedPeople } from './block-filter.mts'
import type { CommunityLinksQueryParams } from './query-types.mts'
import sql, { type SQLStatement } from 'sql-template-strings'

/**
 * Reads the stored vote tallies instead of every ballot. Upvotes carry no time of their own here, so
 * they are dated by the post's creation or the article's publication. This scope is public, so a
 * share counts only when its sender shows shares to everyone.
 */
export function communitySignals(
  viewer: BasicUser | null,
  { cutoff, cutoffId, random }: CommunityLinksQueryParams,
): SQLStatement {
  const direct = sql`
    direct_signals AS (
      SELECT vouch.object_id AS url_id, voucher.id AS user_id, 'vouched' AS signal,
        vouch.created_at AS at
      FROM relation__user__vouch__url vouch
      JOIN users voucher ON voucher.id = vouch.subject_id
      WHERE vouch.deleted_at IS NULL AND vouch.created_at >= ${cutoff}
        AND voucher.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions
          WHERE user_id = voucher.id AND lifted_at IS NULL
        )
`.append(
    viewer ? sql` AND voucher.id NOT IN (`.append(blockedPeople(viewer.id)).append(')') : sql``,
  )
  if (random) return direct.append(')')
  return direct.append(sql`
      UNION ALL
      SELECT entry.url_id, NULL, 'listed', entry.created_at
      FROM community_list_urls entry
      JOIN communities community ON community.id = entry.community_id
      WHERE entry.removed_at IS NULL AND entry.id >= ${cutoffId}
        AND community.visibility = 'public'
        AND community.deleted_at IS NULL AND community.archived_at IS NULL
    ),
    shares AS MATERIALIZED (
      -- Many members share the same post or article, so each is looked up once, at its newest share.
      SELECT share.post_id, share.rss_feed_item_id, MAX(share.created_at) AS at
      FROM follower_distributions share
      JOIN users sharer ON sharer.id = share.sender_user_id
      WHERE share.id >= ${cutoffId}
        AND share.action IN ('post_share', 'rss_feed_item_share')
        AND share.audience = 'all_followers'
        AND share.deleted_at IS NULL AND share.failed_at IS NULL
        AND sharer.shares_visibility = 'everyone' AND sharer.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions
          WHERE user_id = sharer.id AND lifted_at IS NULL
        )
      GROUP BY share.post_id, share.rss_feed_item_id
    ),
    -- Resolve each link once before joining the viewer and root-post eligibility checks.
    post_links AS MATERIALIZED (
      SELECT post.id AS post_id, COALESCE(post.root_post_id, post.id) AS root_id, NULL::uuid AS user_id, reason.signal, post.created_at AS at,
        link.url_id
      FROM (
        -- Most posts hold no link, so the walk starts from the ones that do.
        SELECT link_post.id, link_post.url_id
        FROM posts link_post
        WHERE link_post.id >= ${cutoffId} AND link_post.post_type = 'link'
          AND link_post.url_id IS NOT NULL AND link_post.deleted_at IS NULL
        UNION
        SELECT related.subject_id, related.object_id
        FROM relation__post__related__url related
        WHERE related.subject_id >= ${cutoffId}
          AND related.deleted_at IS NULL AND related.votes_score_net > 0
      ) link(post_id, url_id)
      JOIN posts post ON post.id = link.post_id
      CROSS JOIN LATERAL (
        SELECT 'posted' AS signal
        UNION ALL
        SELECT 'upvoted' WHERE post.votes_score_net > 0
      ) reason
      WHERE post.votes_score_net >= 0
      UNION ALL
      SELECT post.id, COALESCE(post.root_post_id, post.id), NULL, 'shared', link.at, link.url_id
      FROM (
        -- As above: a shared post is read in full only when it holds a link.
        SELECT share.post_id, share.at, link_post.url_id
        FROM shares share
        JOIN posts link_post ON link_post.id = share.post_id
        WHERE link_post.post_type = 'link' AND link_post.url_id IS NOT NULL
          AND link_post.deleted_at IS NULL
        UNION
        SELECT share.post_id, share.at, related.object_id
        FROM shares share
        JOIN relation__post__related__url related ON related.subject_id = share.post_id
        WHERE related.deleted_at IS NULL AND related.votes_score_net > 0
      ) link(post_id, at, url_id)
      JOIN posts post ON post.id = link.post_id
      WHERE post.votes_score_net >= 0
    ),
    item_signals AS (
      SELECT item.id AS item_id, NULL::uuid AS user_id, 'upvoted' AS signal, item.published_at AS at
      FROM rss_feed_items item
      WHERE item.deleted_at IS NULL AND item.votes_score_net > 0
        AND item.published_at >= ${cutoff} AND item.published_at <= CURRENT_TIMESTAMP
      UNION ALL
      SELECT share.rss_feed_item_id, NULL, 'shared', share.at
      FROM shares share
      WHERE share.rss_feed_item_id IS NOT NULL
    )`)
}
