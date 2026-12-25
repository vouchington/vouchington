import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { nextUsernamePrefix } from './search.mts'

const MAX_LIMIT = 25

/**
 * People to suggest to a signed-in viewer, by the start of a username. Unlike `searchUsers`, which
 * looks someone up, this leaves out the accounts that `isUserSearchIndexable` hides and anyone the
 * viewer blocked or muted.
 */
export async function searchDiscoverableUsers(
  query: string,
  options: { limit: number; viewerId: string },
): Promise<{ id: string; username: string }[]> {
  const prefix = query.trim().toLowerCase()
  const upperPrefix = prefix && nextUsernamePrefix(prefix)
  if (!upperPrefix) return []

  const { rows } = await read<{ id: string; username: string }>(sql`/* searchDiscoverableUsers */
    SELECT users.id, users.username
    FROM users
    WHERE users.deleted_at IS NULL
      AND users.username IS NOT NULL
      AND LOWER(users.username) COLLATE "C" >= ${prefix}
      AND LOWER(users.username) COLLATE "C" < ${upperPrefix}
      AND NOT EXISTS (
        SELECT 1 FROM user_suspensions
        WHERE user_suspensions.user_id = users.id AND user_suspensions.lifted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__block__user AS blocks
        WHERE blocks.subject_id = ${options.viewerId} AND blocks.object_id = users.id
          AND blocks.deleted_at IS NULL
      )
      AND NOT EXISTS (
        SELECT 1 FROM relation__user__mute__user AS mutes
        WHERE mutes.subject_id = ${options.viewerId} AND mutes.object_id = users.id
          AND mutes.deleted_at IS NULL
      )
    ORDER BY LOWER(users.username) COLLATE "C", users.id
    LIMIT ${Math.min(options.limit, MAX_LIMIT)}`)
  return rows
}
