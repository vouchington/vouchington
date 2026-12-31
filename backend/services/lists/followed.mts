import { write, type QueryOptions } from '@data-stores/psql'
import assert from 'http-assert'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import { getEntityRelationTableNameOrThrow } from '@services/entity-relations/metadata'
import type { List } from './types.mts'
import { rowToList } from './list-row.mts'

const userListFollowsTable = getEntityRelationTableNameOrThrow({
  subjectType: 'user',
  objectType: 'list',
  predicate: 'follow',
})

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
): Promise<{ results: List[]; page_info: PageInfo }> {
  const limit = options.limit ?? 20
  assert(Number.isInteger(limit), 422, 'limit must be an integer')
  assert(limit > 0 && limit <= 100, 422, 'limit must be between 1 and 100')

  const params: unknown[] = [currentUserId]
  let sql = `/* searchFollowedLists */
    SELECT l.id, l.owner_user_id, l.name, l.description, l.visibility,
           l.created_at, l.updated_at, l.removed_at
    FROM ${userListFollowsTable} relation
    JOIN user_lists l ON l.id = relation.object_id
    WHERE relation.subject_id = (SELECT $1::uuid)
      AND relation.deleted_at IS NULL
      AND l.visibility = 'public'
      AND l.removed_at IS NULL
      AND l.owner_user_id <> (SELECT $1::uuid)
  `
  if (options.after) {
    const cursor = decodeUuidCursor(
      options.after,
      isSimpleCursor,
      'Invalid cursor format: expected id cursor',
    )
    params.push(cursor.id)
    sql += ` AND l.id < $${params.length}::uuid`
  }
  sql += ` ORDER BY l.id DESC LIMIT (SELECT $${params.length + 1}::bigint)`
  params.push(limit + 1)

  // Followed-list visibility is mutable; do not let a lagging replica show a newly private list.
  const { rows } = await write(sql, params, options)
  const hasNextPage = rows.length > limit
  const results = rows.slice(0, limit).map(rowToList)
  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: list => ({ id: list.id }),
    }),
  }
}
