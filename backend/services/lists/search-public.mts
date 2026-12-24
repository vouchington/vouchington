import { read, type QueryOptions } from '@data-stores/psql'
import { escapeLikePattern } from '@modules/search-utils'
import assert from 'http-assert'
import sql from 'sql-template-strings'

const MAX_LIMIT = 100

/** A shorter query has no trigram, so it would read every public list. */
const MIN_QUERY_LENGTH = 3

/**
 * Public lists whose name contains the query, newest first. Unlisted lists are for people with the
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
  if (name.length < MIN_QUERY_LENGTH) return []

  // The matches are materialized so that the name index drives the read in every plan mode. A
  // backward walk of the primary key would read every list when few names match.
  const { rows } = await read<{ id: string; name: string }>(
    sql`/* searchPublicLists */
    WITH matched_lists AS MATERIALIZED (
      SELECT id, name, owner_user_id
      FROM user_lists
      WHERE visibility = 'public'
        AND removed_at IS NULL
        AND LOWER(name) LIKE ${`%${escapeLikePattern(name)}%`} ESCAPE '\\'
    )
    SELECT matched_lists.id, matched_lists.name
    FROM matched_lists
    JOIN users ON users.id = matched_lists.owner_user_id AND users.deleted_at IS NULL
    WHERE NOT EXISTS (
        SELECT 1 FROM user_suspensions
        WHERE user_suspensions.user_id = matched_lists.owner_user_id
          AND user_suspensions.lifted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user AS blocks
        WHERE blocks.subject_id = ${viewerId}::uuid
          AND blocks.object_id = matched_lists.owner_user_id
          AND blocks.deleted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user AS mutes
        WHERE mutes.subject_id = ${viewerId}::uuid
          AND mutes.object_id = matched_lists.owner_user_id
          AND mutes.deleted_at IS NULL
      )
    ORDER BY matched_lists.id DESC
    LIMIT ${limit}`,
    undefined,
    queryOptions,
  )
  return rows
}
