import { shareNoteColumn } from '@services/notifications/delivery-notes'
import { activeShare } from '../../active-share.mts'
import sql, { type SQLStatement } from 'sql-template-strings'
import { getMinUuidv7ForDate } from '@modules/utils/ids'
import { appendPostFeedRelationCTEs } from './relation-ctes.mts'
import { appendEligiblePostsSelect } from './eligible-posts-cte.mts'
import { buildDirectMatchCondition } from './direct-match.mts'
import { buildBroadcastVisibilityFilter } from './visibility-filter.mts'
import {
  appendJoinedCommunityWalkCTEs,
  buildJoinedCommunityDeliveryKeys,
} from './joined-community-walk.mts'
import type { PostFeedPageQueryOptions } from './page-options.mts'

const CURSOR_TIME_FORMAT = `'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'`

/** Inspect sort keys first; membership and viewer eligibility probe only those delivery rows. */
export function buildTopicPostFeedPageQueryBody(
  options: PostFeedPageQueryOptions,
  inspectedRowCap: number,
): SQLStatement {
  const joinedCommunities = options.feedType === 'follow_communities'
  const query = sql`WITH `
  appendPostFeedRelationCTEs(query, options)
  if (joinedCommunities) appendJoinedCommunityWalkCTEs(query, options, inspectedRowCap)
  // Both the result page and continuation tail consume this same independently bounded walk.
  query.append(sql`, inspected_deliveries AS MATERIALIZED (`)
  if (joinedCommunities) query.append(buildJoinedCommunityDeliveryKeys(inspectedRowCap))
  else appendDeliveryKeys(query, options, inspectedRowCap)
  query
    .append(sql`), inspected_tail AS (
    SELECT inspected_deliveries.result_id, inspected_deliveries.entity_id,
      inspected_deliveries.sort_at, inspected_deliveries.hot_score, inspected_deliveries.best_score,
      (count(*) OVER () >= ${inspectedRowCap}`)
    .append(joinedCommunities ? sql` OR EXISTS (SELECT 1 FROM community_walk_stop)` : sql``)
    .append(sql`) AS inspected_has_more
    FROM inspected_deliveries
    ORDER BY `)
    .append(orderBy('inspected_deliveries', true))
    .append(sql` LIMIT 1
  )
  SELECT page.result_id, page.entity_id, page.post_type, page.delivery_type,
    page.shared_by_id, page.shared_at, page.hot_score, page.best_score, page.cursor_sort_at,
    `)
    .append(shareNoteColumn(options.currentUserId, 'page'))
    .append(sql`, tail.inspected_has_more,
    tail.result_id AS inspected_result_id, tail.entity_id AS inspected_entity_id,
    tail.hot_score AS inspected_hot_score, tail.best_score AS inspected_best_score,
    to_char(tail.sort_at AT TIME ZONE 'UTC', `)
    .append(CURSOR_TIME_FORMAT)
    .append(sql`)
      AS inspected_sort_at
  FROM inspected_tail tail
  LEFT JOIN LATERAL (
    SELECT walk.result_id, walk.entity_id, walk.sort_at, eligible_posts.post_type,
      walk.delivery_type, walk.shared_by_id, walk.shared_at, walk.hot_score, walk.best_score,
      to_char(walk.sort_at AT TIME ZONE 'UTC', `)
    .append(CURSOR_TIME_FORMAT)
    .append(sql`)
        AS cursor_sort_at
    FROM (
      -- Presorted, so eligibility stops with the page however few rows the planner expects.
      SELECT inspected_deliveries.* FROM inspected_deliveries
      ORDER BY `)
    .append(orderBy('inspected_deliveries')).append(sql`
    ) walk
    CROSS JOIN LATERAL (`)
  appendEligiblePostsSelect(query, options.eligibilityOptions, sql`walk.entity_id`)
  query.append(sql` LIMIT 1) eligible_posts
    WHERE `)
  if (options.feedType === 'follow_users')
    query.append(sql`(walk.delivery_type = 'share' OR EXISTS (
      SELECT 1 FROM followed_users WHERE followed_users.user_id = walk.direct_author_id
    )) AND `)
  query
    .append(buildBroadcastVisibilityFilter('eligible_posts', options.currentUserId))
    .append(sql` AND (
      (walk.delivery_type = 'direct' AND `)
    .append(buildDirectMatchCondition(options))
    .append(sql`) OR (walk.delivery_type = 'share' AND eligible_posts.community_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM excluded_users WHERE excluded_users.user_id = walk.shared_by_id
    )))
    ORDER BY `)
    .append(orderBy('walk'))
    .append(sql`
    LIMIT ${options.safeLimit + 1}
  ) page ON TRUE
  ORDER BY `)
    .append(orderBy('page'))
  return query
}

function orderBy(alias: string, reverse = false): string {
  const direction = reverse ? 'ASC' : 'DESC'
  return `${alias}.sort_at ${direction}, ${alias}.result_id ${direction}`
}

function appendDeliveryKeys(
  query: SQLStatement,
  options: PostFeedPageQueryOptions,
  cap: number,
): void {
  query.append(sql`SELECT delivery.result_id, delivery.entity_id, delivery.sort_at, delivery.hot_score,
    delivery.best_score, delivery.delivery_type, delivery.shared_by_id, delivery.shared_at,
    delivery.direct_author_id FROM (`)
  appendNewArm(query, options, cap, false)
  if (options.includeSharedPosts) {
    query.append(sql` UNION ALL `)
    appendNewArm(query, options, cap, true)
  }
  query
    .append(sql`) delivery ORDER BY `)
    .append(orderBy('delivery'))
    .append(sql` LIMIT ${cap}`)
}

function appendNewArm(
  query: SQLStatement,
  options: PostFeedPageQueryOptions,
  cap: number,
  shares: boolean,
): void {
  const resultId = shares ? 'post_feed_shares.id' : 'posts.id'
  const sortAt = shares ? 'post_feed_shares.sort_at' : 'posts.created_at'
  query
    .append(sql`(SELECT `)
    .append(resultId)
    .append(sql` AS result_id,
    `)
    .append(shares ? sql`post_feed_shares.post_id` : sql`posts.id`)
    .append(sql` AS entity_id, `)
    // The author is already covered by the direct sort index. This lets follow_users reject
    // unrelated capped rows before entering the dependent viewer/topic eligibility probe.
    .append(shares ? sql`NULL::uuid` : sql`posts.created_by_id`)
    .append(sql` AS direct_author_id, `)
    .append(sortAt)
    .append(sql` AS sort_at, `)
    .append(sql`NULL::float8`)
    .append(sql` AS hot_score, NULL::float8 AS best_score, `)
    .append(
      shares
        ? sql`'share'::text AS delivery_type, post_feed_shares.shared_by_id,
          post_feed_shares.created_at AS shared_at
        FROM post_feed_shares
        WHERE post_feed_shares.recipient_user_id = ${options.currentUserId}
          AND post_feed_shares.shared_by_id IS NOT NULL`.append(activeShare('post_feed_shares'))
        : sql`'direct'::text AS delivery_type, NULL::uuid AS shared_by_id,
          NULL::timestamptz AS shared_at FROM posts WHERE posts.deleted_at IS NULL`,
    )
  if (options.cutoff)
    query
      .append(sql` AND `)
      .append(
        shares
          ? sql`post_feed_shares.sort_at >= ${options.cutoff}`
          : sql`posts.id >= ${getMinUuidv7ForDate(options.cutoff)}`,
      )
  const cursor = options.cursor
  if (cursor?.sort === 'new') {
    if (!shares)
      query.append(
        sql` AND posts.id < ${getMinUuidv7ForDate(new Date(new Date(cursor.sortAt).getTime() + 1))}::uuid`,
      )
    query
      .append(sql` AND (`)
      .append(sortAt)
      .append(sql`, `)
      .append(resultId)
      .append(sql`) < (${cursor.sortAt}::timestamptz, ${cursor.id}::uuid)`)
  }
  // UUIDv7 already orders direct deliveries by their derived creation timestamp. Naming that
  // timestamp here makes PostgreSQL sort the entire time window before it can apply the cap.
  query.append(sql` ORDER BY `)
  if (shares) query.append(sql`post_feed_shares.sort_at DESC, post_feed_shares.id DESC`)
  else query.append(sql`posts.id DESC`)
  query.append(sql` LIMIT ${cap})`)
}
