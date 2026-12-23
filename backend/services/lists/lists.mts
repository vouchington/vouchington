import {
  beginTransaction,
  read,
  write,
  type QueryExecutor,
  type QueryOptions,
} from '@data-stores/psql'
import { invalidate } from '@services/entity-cache/invalidate'
import { evictUserListsStrict } from '@services/entity-cache/detail-read-invalidators'
import assert from 'http-assert'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { List, ListVisibility } from './types.mts'

function rowToList(row: Record<string, unknown>): List {
  return {
    __entity_type: 'list',
    id: row.id as string,
    owner_user_id: row.owner_user_id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    visibility: row.visibility as ListVisibility,
    created_at: row.created_at as Date,
    updated_at: row.updated_at as Date,
    removed_at: (row.removed_at as Date | null) ?? null,
  }
}

export async function createList(
  currentUserId: string,
  provenance: ContentProvenance,
  data: { name: string; description?: string | null; visibility?: ListVisibility },
): Promise<List> {
  await using query = await beginTransaction()
  // lock-reason: prevents: creating a list after the account sweep has drained it; writer: account deletion.
  await query(`/* createList.lockActiveUser */ SELECT fn_lock_active_user_for_mutation($1)`, [
    currentUserId,
  ])
  const { rows } = await query(
    `/* createList */
      INSERT INTO user_lists (
        owner_user_id, name, description, visibility, created_via, created_via_oauth_client_id
      )
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at
      `,
    [
      currentUserId,
      data.name,
      data.description ?? null,
      data.visibility ?? 'private',
      provenance.createdVia,
      provenance.oauthClientId,
    ],
  )
  await query.commit()
  const list = rowToList(rows[0]!)
  return list
}

export async function getListForWrite(listId: string): Promise<List | null> {
  return fetchListById(write, listId)
}

export async function fetchListById(query: QueryExecutor, listId: string): Promise<List | null> {
  const { rows } = await query(
    `/* fetchListById */
    SELECT id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at
    FROM user_lists
    WHERE id = $1
      AND removed_at IS NULL
    LIMIT 1
    `,
    [listId],
  )
  if (rows.length === 0) return null
  return rowToList(rows[0]!)
}

export async function updateList(
  currentUserId: string,
  listId: string,
  data: { name?: string; description?: string | null; visibility?: ListVisibility },
): Promise<List> {
  await evictUserListsStrict(listId)
  await using query = await beginTransaction()
  // lock-reason: prevents: changing list visibility or owned data during erasure; writer: account deletion.
  await query(`/* updateList.lockActiveUser */ SELECT fn_lock_active_user_for_mutation($1)`, [
    currentUserId,
  ])
  const { rows } = await query(
    `/* updateList */
      UPDATE user_lists
      SET
        name = COALESCE($3, name),
        description = CASE WHEN $4::boolean THEN $5 ELSE description END,
        visibility = COALESCE($6, visibility)
      WHERE id = $1
        AND owner_user_id = $2
        AND removed_at IS NULL
      RETURNING id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at
      `,
    [
      listId,
      currentUserId,
      data.name ?? null,
      'description' in data,
      data.description ?? null,
      data.visibility ?? null,
    ],
  )
  assert(rows.length > 0, 404, 'List not found')
  await query.commit()
  await invalidate.user_lists(listId)
  return rowToList(rows[0]!)
}

export async function softDeleteList(currentUserId: string, listId: string): Promise<void> {
  await evictUserListsStrict(listId)
  const { rows } = await write(
    `/* softDeleteList */
    UPDATE user_lists
    SET removed_at = NOW()
    WHERE id = $1
      AND owner_user_id = $2
      AND removed_at IS NULL
    RETURNING id
    `,
    [listId, currentUserId],
  )
  assert(rows.length > 0, 404, 'List not found')
  await invalidate.user_lists(listId)
}

export async function searchUserLists(
  ownerUserId: string,
  options: QueryOptions & { limit?: number; after?: string; includePrivate?: boolean } = {},
): Promise<{ results: List[]; page_info: PageInfo }> {
  const limit = options.limit ?? 20
  assert(Number.isInteger(limit), 422, 'limit must be an integer')
  assert(limit > 0 && limit <= 100, 422, 'limit must be between 1 and 100')

  const params: unknown[] = [ownerUserId]
  // Keep the owner and limit as execution parameters so custom plans can use the ordered owner index.
  let sql = `/* searchUserLists */
    SELECT id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at
    FROM user_lists
    WHERE owner_user_id = (SELECT $1::uuid)
      AND removed_at IS NULL
  `
  // Private lists are included unless the caller leaves them out; the filter runs in SQL so the
  // page, its size and its cursor are all computed over the lists the caller may read.
  if (options.includePrivate === false) sql += `  AND visibility <> 'private'\n`

  if (options.after) {
    const cursor = decodeUuidCursor(
      options.after,
      isSimpleCursor,
      'Invalid cursor format: expected id cursor',
    )
    params.push(cursor.id)
    sql += ` AND id < $${params.length}::uuid`
  }

  sql += ` ORDER BY id DESC LIMIT (SELECT $${params.length + 1}::bigint)`
  params.push(limit + 1)

  const { rows } = await read(sql, params, options)
  const hasNextPage = rows.length > limit
  const results = rows.slice(0, limit).map(rowToList)

  return {
    results,
    page_info: buildPageInfo(results, {
      hasNextPage,
      getCursor: r => ({ id: r.id }),
    }),
  }
}
