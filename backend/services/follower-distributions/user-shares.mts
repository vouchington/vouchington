import { write } from '@data-stores/psql'
import {
  buildPublicPostEligibilityFilter,
  buildViewerPostDiscoveryEligibilityFilter,
} from '@modules/feed-query-builders'
import { itemHasDiscoverableSourceSql } from '@modules/feed-query-builders/discoverability-sql'
import { decodeUuidCursor, encodeCursor, isSimpleCursor } from '@modules/pagination'
import { visibleRssText } from '@modules/utils'
import { clampLimit, clampAnonLimit } from '@services/pagination'
import { visibleSharerQuery } from '@services/users/visible-sharer'
import type { BasicUser, UserPrivacyAudience } from '@services/users/types'
import { getPostPagePath } from '@ts-shared/utils/post-paths'
import createError from 'http-errors'
import sql from 'sql-template-strings'
import { getFollowerDistributionsWorkLimit } from './work-limits.mts'

type Row = {
  shares_visibility: UserPrivacyAudience
  id: string | null
  shared_at: Date | null
  note: string | null
  entity_id: string | null
  post_type: string | null
  title: string | null
  is_owner: boolean | null
  has_older_after_limit: boolean | null
}

/**
 * One primary snapshot covers both audience and current publication state.
 * Eligibility is a correlated `LIMIT 1` probe per share so the planner cannot merge-join or
 * hash-join the content side, which reads every share the sender has before the page limit.
 * The inner subquery bounds inspected sender shares per page (`shares_page_scan_limit`) before
 * the eligibility probe while still stopping early once the page and its lookahead fill.
 */
export async function getUserShares(
  currentUser: BasicUser | null,
  idOrSlug: string,
  options: { limit?: number; after?: string } = {},
) {
  const limit = currentUser ? clampLimit(options.limit) : clampAnonLimit(clampLimit(options.limit))
  const scanLimit = getFollowerDistributionsWorkLimit('shares_page_scan_limit')
  const after = options.after
    ? decodeUuidCursor(options.after, isSimpleCursor, 'Invalid cursor format').id
    : undefined
  const viewer = currentUser?.id ?? null
  const statement = sql`/* getUserShares */
    WITH sharer AS MATERIALIZED (`.append(visibleSharerQuery(currentUser, idOrSlug)).append(sql`)
    SELECT sharer.shares_visibility, sharer.id = ${viewer} AS is_owner, page.*
    FROM sharer
    LEFT JOIN LATERAL (
      SELECT d.id, d.created_at AS shared_at, d.note,
        entity.entity_id, entity.post_type, entity.title,
        (
          d.pos = ${scanLimit}
          AND EXISTS (
            SELECT 1
            FROM follower_distributions older
            WHERE older.sender_user_id = sharer.id
              AND older.action IN ('post_share','rss_feed_item_share')
              AND older.audience = 'all_followers'
              AND older.deleted_at IS NULL
              AND older.failed_at IS NULL
              AND older.id < d.id
          )
        ) AS has_older_after_limit
      FROM (
        SELECT d.id, d.created_at, d.note, d.post_id, d.rss_feed_item_id,
          row_number() OVER (ORDER BY d.id DESC) AS pos
        FROM follower_distributions d
        WHERE d.sender_user_id = sharer.id
          AND d.action IN ('post_share','rss_feed_item_share')
          AND d.audience = 'all_followers'
          AND d.deleted_at IS NULL AND d.failed_at IS NULL`)
  if (after) statement.append(sql` AND d.id < ${after}::uuid`)
  statement
    .append(sql`
        ORDER BY d.id DESC
        LIMIT ${scanLimit}
      ) d
      LEFT JOIN LATERAL (
        SELECT post.id AS entity_id, post.post_type, COALESCE(post.title,'') AS title
        FROM posts post
        JOIN posts root_post ON root_post.id = COALESCE(post.root_post_id, post.id)
        WHERE post.id = d.post_id
          AND post.post_type NOT IN ('comment','topic_recommendation')
          AND NOT EXISTS (SELECT 1 FROM relation__user__block__user
            WHERE deleted_at IS NULL AND (
              (subject_id = post.created_by_id AND object_id = ${viewer})
              OR (subject_id = ${viewer} AND object_id = post.created_by_id)
            ))
          AND `)
    .append(
      currentUser
        ? buildViewerPostDiscoveryEligibilityFilter('post', 'root_post', {
            currentUserId: currentUser.id,
            isAdministrator: currentUser.roles.includes('administrator'),
          })
        : buildPublicPostEligibilityFilter('post', 'root_post'),
    ).append(sql`
        UNION ALL
        SELECT item.id, NULL, COALESCE(item.data->>'title','')
        FROM rss_feed_items item
        WHERE item.id = d.rss_feed_item_id AND item.deleted_at IS NULL AND `)
  statement.append(itemHasDiscoverableSourceSql('item.id')).append(sql`
        LIMIT 1
      ) entity ON TRUE
      WHERE entity.entity_id IS NOT NULL OR sharer.id = ${viewer} OR d.pos = ${scanLimit}
      ORDER BY d.id DESC LIMIT ${limit + 1}
    ) page ON TRUE
    ORDER BY page.id DESC`)
  const { rows } = await write<Row>(statement)
  if (!rows[0]) throw createError(404, 'User not found')
  // A hidden row at the scan boundary advances a visitor's cursor without becoming a result.
  const visible = rows.filter(
    (row): row is Row & { id: string; shared_at: Date } =>
      row.id !== null && (row.entity_id !== null || row.is_owner === true),
  )
  const stoppedAt = rows.find(row => row.id !== null && row.has_older_after_limit === true)
  const results = visible.slice(0, limit).map(row => {
    const share = { id: row.id, shared_at: row.shared_at.toISOString(), note: row.note }
    if (row.entity_id === null || row.title === null)
      return { ...share, unavailable: true as const }
    return {
      ...share,
      entity_id: row.entity_id,
      entity_type: row.post_type ? ('post' as const) : ('rss_feed_item' as const),
      title: (row.post_type ? row.title.trim() : visibleRssText(row.title)) || row.entity_id,
      path: row.post_type
        ? getPostPagePath(row.post_type, row.entity_id)
        : `/news?rss_item=${row.entity_id}`,
    }
  })
  const hasNextPage = visible.length > limit || stoppedAt !== undefined
  const endCursorId = visible.length > limit ? results.at(-1)!.id : (stoppedAt?.id ?? null)
  return {
    shares_visibility: rows[0].shares_visibility,
    results,
    page_info: {
      has_next_page: hasNextPage,
      start_cursor: results[0] ? encodeCursor({ id: results[0].id }) : null,
      end_cursor: endCursorId ? encodeCursor({ id: endCursorId }) : null,
    },
  }
}
