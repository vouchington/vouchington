import { creationFingerprint, requireCreationReplay } from '@modules/utils/creation-replay'
import { beginTransaction, read, write, type QueryOptions } from '@data-stores/psql'
import assert from 'http-assert'
import { buildPageInfo, decodeUuidCursor, isSimpleCursor } from '@modules/pagination'
import type { PageInfo } from '@voucha/types/pagination'
import type {
  ContentCreationChannel,
  ContentProvenance,
} from '@voucha/types/entities/content-provenance'
import type { List, ListVisibility } from './types.mts'
import { rowToList } from './list-row.mts'

export async function createList(
  currentUserId: string,
  provenance: ContentProvenance,
  data: {
    name: string
    description?: string | null
    visibility?: ListVisibility
    idempotencyKey?: string | null
  },
): Promise<List> {
  await using query = await beginTransaction()
  // lock-reason: prevents: creating a list after the account sweep has drained it; writer: account deletion.
  await query(`/* createList.lockActiveUser */ SELECT fn_lock_active_user_for_mutation($1)`, [
    currentUserId,
  ])
  const key = data.idempotencyKey ?? null
  const fingerprint = creationFingerprint(key, [
    data.name,
    data.description ?? null,
    data.visibility ?? 'private',
    provenance.createdVia,
    provenance.oauthClientId,
  ])
  const { rows } = await query(
    `/* createList */
      INSERT INTO user_lists (
        owner_user_id, name, description, visibility, created_via, created_via_oauth_client_id,
        idempotency_key, creation_fingerprint
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (idempotency_key, owner_user_id) WHERE idempotency_key IS NOT NULL DO NOTHING
      RETURNING id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at
      `,
    [
      currentUserId,
      data.name,
      data.description ?? null,
      data.visibility ?? 'private',
      provenance.createdVia,
      provenance.oauthClientId,
      key,
      fingerprint,
    ],
  )
  let stored = rows[0]
  // A replica could still miss the winning insert after a concurrent retry.
  if (!stored) {
    const existing = await query(
      `/* createList:replay */
        SELECT id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at
        FROM user_lists
        WHERE idempotency_key = $1 AND owner_user_id = $2 AND creation_fingerprint = $3
          AND removed_at IS NULL`,
      [key, currentUserId, fingerprint],
    )
    stored = requireCreationReplay(existing.rows[0])
  }
  await query.commit()
  return rowToList(stored)
}

export async function getListForWrite(listId: string): Promise<List | null> {
  return (await getListWithSource(listId))?.list ?? null
}

// Check visibility on the primary. Keep the raw creation source separate from the public list.
export async function getListWithSource(listId: string) {
  const { rows } = await write<{
    created_via: ContentCreationChannel
    created_via_oauth_client_id: string | null
  }>(
    `/* fetchListById */
    SELECT id, owner_user_id, name, description, visibility, created_at, updated_at, removed_at,
           created_via, created_via_oauth_client_id
    FROM user_lists
    WHERE id = $1
      AND removed_at IS NULL
    LIMIT 1
    `,
    [listId],
  )
  const row = rows[0]
  if (!row) return null
  const { created_via, created_via_oauth_client_id } = row
  return { list: rowToList(row), source: { created_via, created_via_oauth_client_id } }
}

export async function updateList(
  currentUserId: string,
  listId: string,
  data: { name?: string; description?: string | null; visibility?: ListVisibility },
): Promise<List> {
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
  await query.commit()
  assert(rows.length > 0, 404, 'List not found')
  const list = rowToList(rows[0]!)
  return list
}

export async function softDeleteList(currentUserId: string, listId: string): Promise<void> {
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
