import { read, type QueryOptions } from '@data-stores/psql'
import { escapeLikePattern } from '@modules/search-utils'
import assert from 'http-assert'
import sql from 'sql-template-strings'

const MAX_LIMIT = 100

/**
 * Whether the name index can narrow a query. PostgreSQL takes trigrams from letters and digits only,
 * and pads a word with two blanks where it starts and one where it ends. In `%query%` a word starts
 * or ends only beside another character of the query. Without a trigram, the search would read
 * every public list.
 */
const HAS_TRIGRAM = /[\p{L}\p{N}]{3}|[^\p{L}\p{N}][\p{L}\p{N}]|[\p{L}\p{N}]{2}[^\p{L}\p{N}]/u

/**
 * Public lists whose name contains the query, closest name first, then newest. Unlisted lists are for people with the
 * link, so they never match. Lists of deleted and suspended owners are left out, and so are lists
 * of people the viewer blocked or muted.
 */
export async function searchPublicLists(
  query: string,
  options: QueryOptions & { limit: number; viewerId?: string },
): Promise<{ id: string; name: string }[]> {
  const { limit, viewerId = null, ...queryOptions } = options
  assert(
    Number.isInteger(limit) && limit > 0 && limit <= MAX_LIMIT,
    422,
    'limit must be between 1 and 100',
  )
  const name = query.trim().toLowerCase()
  if (!HAS_TRIGRAM.test(name)) return []

  // Every match contains the query, so the shortest name is the closest one. No index has this order,
  // so the name index drives the read and no plan walks every list to find a few matches.
  const { rows } = await read<{ id: string; name: string }>(
    sql`/* searchPublicLists */
    SELECT user_lists.id, user_lists.name
    FROM user_lists
    JOIN users ON users.id = user_lists.owner_user_id AND users.deleted_at IS NULL
    WHERE user_lists.visibility = 'public'
      AND user_lists.removed_at IS NULL
      AND LOWER(user_lists.name) LIKE ${`%${escapeLikePattern(name)}%`} ESCAPE '\\'
      AND NOT EXISTS (
        SELECT 1 FROM user_suspensions
        WHERE user_suspensions.user_id = user_lists.owner_user_id
          AND user_suspensions.lifted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user AS blocks
        WHERE blocks.subject_id = ${viewerId}::uuid
          AND blocks.object_id = user_lists.owner_user_id
          AND blocks.deleted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user AS mutes
        WHERE mutes.subject_id = ${viewerId}::uuid
          AND mutes.object_id = user_lists.owner_user_id
          AND mutes.deleted_at IS NULL
      )
    ORDER BY char_length(user_lists.name), user_lists.id DESC
    LIMIT ${limit}`,
    undefined,
    queryOptions,
  )
  return rows
}
