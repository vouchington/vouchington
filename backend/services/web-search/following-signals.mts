import { blockedPeople } from './block-filter.mts'
import type { CommunityLinksQueryParams } from './community-query.mts'
import type { BasicUser } from '@services/users/types'
import sql, { type SQLStatement } from 'sql-template-strings'

/** Follow limits bound the people; each person's rows are read newest first inside the window. */
export function followingSignals(
  currentUser: BasicUser,
  { cutoff, cutoffId, random }: CommunityLinksQueryParams,
): SQLStatement {
  const viewer = currentUser.id
  const isAdministrator = currentUser.roles.includes('administrator')
  const direct = sql`
    followed AS MATERIALIZED (
      SELECT follows.object_id AS id, EXISTS (
        SELECT 1 FROM relation__user__follow__user reverse
        WHERE reverse.subject_id = follows.object_id
          AND reverse.object_id = ${viewer}
          AND reverse.deleted_at IS NULL
      ) AS is_mutual
      FROM relation__user__follow__user follows
      WHERE follows.subject_id = ${viewer} AND follows.deleted_at IS NULL
    ),
    people AS MATERIALIZED (
      SELECT person.id,
        (${isAdministrator} OR person.likes_visibility IN ('everyone', 'users', 'followers')
          OR (person.likes_visibility = 'mutual_followers' AND followed.is_mutual)) AS shows_likes`
    .append(
      random
        ? sql``
        : sql`,
        (${isAdministrator} OR person.shares_visibility IN ('everyone', 'users', 'followers')
          OR (person.shares_visibility = 'mutual_followers' AND followed.is_mutual)) AS shows_shares`,
    )
    .append(sql`
      FROM followed
      JOIN users person ON person.id = followed.id
      WHERE person.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM user_suspensions
          WHERE user_id = person.id AND lifted_at IS NULL
        )
        AND person.id NOT IN (`)
    .append(blockedPeople(viewer)).append(sql`)
    ),
    direct_signals AS (
      SELECT vouch.object_id AS url_id, people.id AS user_id, 'vouched' AS signal,
        vouch.created_at AS at
      FROM people
      JOIN relation__user__vouch__url vouch ON vouch.subject_id = people.id
      WHERE people.shows_likes AND vouch.deleted_at IS NULL AND vouch.created_at >= ${cutoff}
    )
`)
  if (random) return direct
  return direct.append(sql`,
    post_signals AS (
      SELECT post.id AS post_id, people.id AS user_id, 'posted' AS signal, post.created_at AS at
      FROM people
      JOIN posts post ON post.created_by_id = people.id
      WHERE post.id >= ${cutoffId} AND NOT post.is_anonymous
      UNION ALL
      SELECT vote.post_id, people.id, 'upvoted', vote.created_at
      FROM people
      JOIN post_votes vote ON vote.user_id = people.id
      WHERE people.shows_likes AND vote.id >= ${cutoffId} AND vote.score > 0
        AND NOT EXISTS (
          SELECT 1 FROM post_votes newer
          WHERE newer.user_id = vote.user_id AND newer.post_id = vote.post_id AND newer.id > vote.id
        )
      UNION ALL
      SELECT share.post_id, people.id, 'shared', share.created_at
      FROM people
      JOIN follower_distributions share ON share.sender_user_id = people.id
      WHERE people.shows_shares AND share.id >= ${cutoffId}
        AND share.action = 'post_share' AND share.audience = 'all_followers'
        AND share.deleted_at IS NULL AND share.failed_at IS NULL
      UNION ALL
      SELECT entry.post_id, people.id, 'listed', entry.created_at
      FROM people
      JOIN user_lists list ON list.owner_user_id = people.id
      JOIN user_list_posts entry ON entry.user_list_id = list.id
      WHERE list.visibility = 'public' AND list.removed_at IS NULL
        AND entry.removed_at IS NULL AND entry.id >= ${cutoffId}
    ),
    -- Few posts hold a link, so the links are found before the visibility checks below.
    post_links AS MATERIALIZED (
      SELECT signal.post_id, signal.user_id, signal.signal, signal.at, link.url_id
      FROM post_signals signal
      CROSS JOIN LATERAL (
        SELECT link_post.url_id FROM posts link_post
        WHERE link_post.id = signal.post_id AND link_post.post_type = 'link'
          AND link_post.url_id IS NOT NULL
        UNION
        SELECT related.object_id
        FROM relation__post__related__url related
        WHERE related.subject_id = signal.post_id
          AND related.deleted_at IS NULL
          AND related.votes_score_net > 0
      ) link(url_id)
    ),
    item_signals AS (
      SELECT vote.rss_feed_item_id AS item_id, people.id AS user_id, 'upvoted' AS signal,
        vote.created_at AS at
      FROM people
      JOIN rss_feed_item_votes vote ON vote.user_id = people.id
      WHERE people.shows_likes AND vote.id >= ${cutoffId} AND vote.score > 0
        AND NOT EXISTS (
          SELECT 1 FROM rss_feed_item_votes newer
          WHERE newer.user_id = vote.user_id
            AND newer.rss_feed_item_id = vote.rss_feed_item_id
            AND newer.id > vote.id
        )
      UNION ALL
      SELECT share.rss_feed_item_id, people.id, 'shared', share.created_at
      FROM people
      JOIN follower_distributions share ON share.sender_user_id = people.id
      WHERE people.shows_shares AND share.id >= ${cutoffId}
        AND share.action = 'rss_feed_item_share' AND share.audience = 'all_followers'
        AND share.deleted_at IS NULL AND share.failed_at IS NULL
      UNION ALL
      SELECT entry.rss_feed_item_id, people.id, 'listed', entry.created_at
      FROM people
      JOIN user_lists list ON list.owner_user_id = people.id
      JOIN user_list_rss_feed_items entry ON entry.user_list_id = list.id
      WHERE list.visibility = 'public' AND list.removed_at IS NULL
        AND entry.removed_at IS NULL AND entry.id >= ${cutoffId}
    )`)
}
