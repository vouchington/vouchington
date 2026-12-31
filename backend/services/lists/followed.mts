import { write, type QueryOptions } from '@data-stores/psql'
import assert from 'http-assert'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import { clampLimit } from '@services/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import { relationLimitsMaxValues } from '@services/entity-relations/relation-limits-config'
import type { List } from './types.mts'
import { rowToList } from './list-row.mts'

export async function getFollowableListIds(
  currentUserId: string,
  listIds: readonly string[],
): Promise<string[]> {
  if (listIds.length === 0) return []
  // Admission must observe visibility changes that have already committed on the primary.
  const { rows } = await write(
    `/* getFollowableListIds */
      SELECT id
      FROM user_lists
      WHERE id = ANY($1::uuid[])
        AND owner_user_id <> $2
        AND visibility = 'public'
        AND removed_at IS NULL
    `,
    [listIds, currentUserId],
  )
  return rows.map(row => row.id as string)
}

export async function searchFollowedLists(
  currentUserId: string,
  options: QueryOptions & { limit?: number; after?: string } = {},
): Promise<{ results: List[]; page_info: PageInfo; unavailable_list_ids: string[] }> {
  if (options.limit !== undefined) {
    assert(Number.isInteger(options.limit), 422, 'limit must be an integer')
    assert(options.limit > 0, 422, 'limit must be positive')
    assert(options.limit <= 100, 422, 'limit must not exceed 100')
  }
  const limit = clampLimit(options.limit, 20)

  const after = options.after
    ? decodeUuidCursor(options.after, isSimpleCursor, 'Invalid cursor format: expected id cursor')
        .id
    : null
  // Use one primary snapshot for both collections. Only return the viewer's own
  // bookmark targets for unavailable lists, without owner, title or visibility.
  const { rows } = await write(
    `/* searchFollowedLists */
    WITH followed AS MATERIALIZED (
      SELECT f.object_id AS id, l.visibility = 'public' AS available
      FROM relation__user__follow__list f
      JOIN user_lists l ON l.id = f.object_id
      WHERE f.subject_id = $1 AND f.deleted_at IS NULL
        AND l.removed_at IS NULL AND l.owner_user_id <> $1
      ORDER BY f.object_id DESC LIMIT $4
    ), page AS (
      (SELECT id, available FROM followed WHERE available AND ($2::uuid IS NULL OR id < $2)
       ORDER BY id DESC LIMIT $3)
      UNION ALL
      SELECT id, available FROM followed WHERE NOT available AND $2 IS NULL
    )
    SELECT f.id, f.available, l.owner_user_id, l.name, l.description, l.visibility,
           l.created_at, l.updated_at, l.removed_at
    FROM page f
    LEFT JOIN user_lists l ON f.available AND l.id = f.id
    ORDER BY f.id DESC`,
    [currentUserId, after, limit + 1, relationLimitsMaxValues.follow_list],
    options,
  )
  const visible = rows.filter(row => row.available)
  const hasNextPage = visible.length > limit
  const results = visible.slice(0, limit).map(rowToList)
  return {
    results,
    unavailable_list_ids: rows.flatMap(row => (row.available ? [] : [row.id as string])),
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: list => ({ id: list.id }),
    }),
  }
}
