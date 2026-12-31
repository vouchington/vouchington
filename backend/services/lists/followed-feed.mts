import { write } from '@data-stores/psql'
import { getPostPagePath } from '@ts-shared/utils/post-paths'
import { listFeedConfig } from './feed-config.mts'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import { getRelationTypeLimit } from '@services/entity-relations/relation-limits-config'
import { clampLimit } from '@services/pagination'
import { sliceRawKeysetPage } from '@vouchington/pagination'
import sql from 'sql-template-strings'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'
import { candidatePostFacts } from './item-facts.mts'
import { rowToListItem } from './item-row.mts'
import { listPostDiscoveryFilter } from './listable.mts'
import type { ListItemType } from './types.mts'

function followedFeedQuery(
  currentUserId: string,
  isAdministrator: boolean,
  limit: number,
  after?: string,
) {
  const follows = getRelationTypeLimit('relation__user__follow__list') ?? 0
  const candidates = getBoundedPositiveIntegerField(listFeedConfig, 'max_feed_candidates', {
    defaultValue: 100,
    maxValue: 500,
  })
  // Keep the same recent window across pages. Applying the cursor inside either
  // index walk would bring back older copies of an item from another list.
  const query = sql`/* followedFeedQuery */
    WITH followed AS MATERIALIZED (
      SELECT object_id FROM relation__user__follow__list
      WHERE subject_id = ${currentUserId} AND deleted_at IS NULL
      ORDER BY object_id LIMIT ${follows}
    ), recent AS MATERIALIZED (
      SELECT li.*, l.id AS list_id, l.name AS list_name
      FROM followed f JOIN user_lists l ON l.id = f.object_id
      CROSS JOIN LATERAL (
        (SELECT id, post_id AS entity_id, 'post'::user_list_item_types AS item_type,
                created_at, order_index FROM user_list_posts
         WHERE user_list_id = l.id AND removed_at IS NULL ORDER BY id DESC LIMIT ${candidates})
        UNION ALL
        (SELECT id, rss_feed_item_id, 'rss_feed_item'::user_list_item_types,
                created_at, order_index FROM user_list_rss_feed_items
         WHERE user_list_id = l.id AND removed_at IS NULL ORDER BY id DESC LIMIT ${candidates})
      ) li
      WHERE l.visibility = 'public' AND l.removed_at IS NULL AND l.owner_user_id <> ${currentUserId}
      ORDER BY li.id DESC LIMIT ${candidates}
    ), newest AS MATERIALIZED (
      SELECT DISTINCT ON (item_type, entity_id) * FROM recent
      ORDER BY item_type, entity_id, id DESC
    )
    SELECT * FROM (
      SELECT n.*, candidate_post.post_type::text AS post_type, NULL::text AS media_type, `
  query
    .append(candidatePostFacts)
    .append(sql`
      FROM newest n JOIN posts candidate_post ON candidate_post.id = n.entity_id
      JOIN posts root_post ON root_post.id = COALESCE(candidate_post.root_post_id, candidate_post.id)
      WHERE n.item_type = 'post' AND `)
    .append(listPostDiscoveryFilter(currentUserId, isAdministrator))
  query.append(sql`
      UNION ALL
      SELECT n.*, NULL::text, rfi.media_type::text,
        COALESCE(NULLIF(BTRIM(rfi.data->>'title'), ''), u.url), NULL::text, NULL::text
      FROM newest n JOIN rss_feed_items rfi ON rfi.id = n.entity_id
      JOIN urls u ON u.id = rfi.url_id
      WHERE n.item_type = 'rss_feed_item' AND rfi.deleted_at IS NULL
        AND EXISTS (SELECT 1 FROM rss_feed_item_sources s JOIN rss_feeds rf ON rf.id = s.rss_feed_id
                    WHERE s.rss_feed_item_id = rfi.id AND rf.deleted_at IS NULL AND rf.is_enabled)
    ) visible`)
  if (after) query.append(sql` WHERE visible.id < ${after}::uuid`)
  return query.append(sql` ORDER BY visible.id DESC LIMIT ${limit + 1}`)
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
  const { rows } = await write<{
    id: string
    item_type: ListItemType
    list_name: string
    post_type: string | null
    entity_id: string
  }>(followedFeedQuery(currentUserId, options.isAdministrator, limit, after))
  const { window, hasMore } = sliceRawKeysetPage(rows, limit)
  return {
    results: window.map(row => ({
      ...rowToListItem(row, row.item_type),
      list_name: row.list_name,
      path: row.post_type
        ? getPostPagePath(row.post_type, row.entity_id)
        : `/news?rss_item=${row.entity_id}`,
    })),
    page_info: buildPageInfo(window, { hasNextPage: hasMore, getCursor: row => ({ id: row.id }) }),
  }
}
