import { write } from '@data-stores/psql'
import { getPostCommentPagePath, getPostPagePath } from '@ts-shared/utils/post-paths'
import { listFeedConfig } from './feed-config.mts'
import { buildPageInfo, decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import { relationLimitsMaxValues } from '@services/entity-relations/relation-limits-config'
import { clampLimit } from '@services/pagination'
import sql from 'sql-template-strings'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { candidatePostFacts } from './item-facts.mts'
import { rowToListItem } from './item-row.mts'
import { listRowReadFlag } from './read-bookmark-sql.mts'
import { listPostDiscoveryFilter } from './listable.mts'
import type { ListItemType } from './types.mts'

function followedFeedQuery(
  currentUserId: string,
  isAdministrator: boolean,
  pageSize: number,
  after?: string,
) {
  // Admission can drop below existing follows. Read up to the hard ceiling.
  const follows = relationLimitsMaxValues.follow_list
  // Seek at most one requested page plus a continuation row from each index.
  // The cursor advances across raw additions even if every entry is a duplicate.
  const candidates = Math.min(
    pageSize,
    getBoundedPositiveIntegerField(listFeedConfig, 'max_feed_candidates', {
      defaultValue: 100,
      maxValue: 100,
    }),
  )
  const before = after ? sql` AND id < ${after}::uuid` : sql``
  // Active membership is unique per (list, post). Keep each newer-post check
  // on that key even when all followed lists contain the same popular item.
  const query = sql`/* followedFeedQuery */
    WITH followed AS MATERIALIZED (
      SELECT object_id, l.name FROM relation__user__follow__list f
      JOIN user_lists l ON l.id = f.object_id
      WHERE subject_id = ${currentUserId} AND f.deleted_at IS NULL
      AND l.visibility = 'public' AND l.removed_at IS NULL AND l.owner_user_id <> ${currentUserId}
      ORDER BY object_id LIMIT ${follows}
    ), recent AS MATERIALIZED (
      SELECT li.*, l.object_id AS list_id, l.name AS list_name
      FROM followed l
      CROSS JOIN LATERAL (
        (SELECT id, post_id AS entity_id, 'post'::user_list_item_types AS item_type,
                created_at, order_index FROM user_list_posts
         WHERE user_list_id = l.object_id AND removed_at IS NULL`
    .append(before)
    .append(sql`
         ORDER BY id DESC LIMIT ${candidates + 1})
        UNION ALL
        (SELECT id, rss_feed_item_id, 'rss_feed_item'::user_list_item_types,
                created_at, order_index FROM user_list_rss_feed_items
         WHERE user_list_id = l.object_id AND removed_at IS NULL`)
    .append(before).append(sql`
         ORDER BY id DESC LIMIT ${candidates + 1})
      ) li
      ORDER BY li.id DESC LIMIT ${candidates + 1}
    ), newest AS MATERIALIZED (
      SELECT r.* FROM recent r WHERE CASE r.item_type
        WHEN 'post' THEN NOT EXISTS (
          SELECT 1 FROM followed f CROSS JOIN LATERAL (
            SELECT id FROM user_list_posts
            WHERE user_list_id = f.object_id AND post_id = r.entity_id AND removed_at IS NULL
            LIMIT 1
          ) p WHERE p.id > r.id
        )
        WHEN 'rss_feed_item' THEN NOT EXISTS (
          SELECT 1 FROM followed f JOIN user_list_rss_feed_items i ON i.user_list_id = f.object_id
          WHERE i.rss_feed_item_id = r.entity_id AND i.removed_at IS NULL AND i.id > r.id
        )
      END
    ), visible AS (
      SELECT n.*, candidate_post.post_type::text AS post_type, NULL::text AS media_type,
        root_post.id AS root_id, root_post.post_type::text AS root_type, `)
  query
    .append(candidatePostFacts)
    .append(sql`
      FROM newest n JOIN posts candidate_post ON candidate_post.id = n.entity_id
      JOIN posts root_post ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
      WHERE n.item_type = 'post' AND `)
    .append(listPostDiscoveryFilter(currentUserId, isAdministrator))
  query
    .append(sql`
      UNION ALL
      SELECT n.*, NULL::text, rfi.media_type::text, NULL::uuid, NULL::text,
        COALESCE(NULLIF(BTRIM(rfi.data->>'title'), ''), u.url), NULL::text, NULL::text
      FROM newest n JOIN rss_feed_items rfi ON rfi.id = n.entity_id
      JOIN urls u ON u.id = rfi.url_id
      WHERE n.item_type = 'rss_feed_item' AND rfi.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM rss_feed_item_sources s JOIN rss_feeds rf ON rf.id = s.rss_feed_id
                    WHERE s.rss_feed_item_id = rfi.id AND rf.deleted_at IS NULL AND rf.is_enabled)
    )
    SELECT recent.id AS scanned_id, candidate_page.*, CASE WHEN candidate_page.id IS NOT NULL THEN `)
    .append(listRowReadFlag(currentUserId)).append(sql` END AS is_read FROM recent
    LEFT JOIN visible candidate_page ON candidate_page.id = recent.id ORDER BY recent.id DESC`)
  return { query, candidates }
}

export async function searchFollowedFeed(
  currentUserId: string,
  options: {
    isAdministrator: boolean
    limit?: number
    after?: string
  },
) {
  const limit = clampLimit(options.limit, 20)
  const after = options.after
    ? decodeUuidCursor(options.after, isSimpleCursor, 'Invalid list feed cursor').id
    : undefined
  // A newly private list must disappear even while the replica lags.
  const { query, candidates } = followedFeedQuery(
    currentUserId,
    options.isAdministrator,
    limit,
    after,
  )
  const { rows } = await write<{
    scanned_id: string
    id: string | null
    item_type: ListItemType
    list_name: string
    post_type: string | null
    root_id: string
    root_type: string
    entity_id: string
  }>(query)
  const scanned = rows.slice(0, candidates)
  const window = scanned.flatMap(row => (row.id ? [{ ...row, id: row.id }] : []))
  const page_info = buildPageInfo(window, {
    hasNextPage: false,
    getCursor: row => ({ id: row.id }),
  })
  if (rows.length > candidates) {
    page_info.has_next_page = true
    page_info.end_cursor = encodeCursor({ id: scanned.at(-1)!.scanned_id })
  }
  return {
    results: window.map(row => ({
      ...rowToListItem(row, row.item_type),
      list_name: row.list_name,
      path:
        row.post_type === 'comment'
          ? getPostCommentPagePath(row.root_type, row.root_id, row.entity_id)
          : row.post_type
            ? getPostPagePath(row.post_type, row.entity_id)
            : `/news?rss_item=${row.entity_id}`,
    })),
    page_info,
  }
}
