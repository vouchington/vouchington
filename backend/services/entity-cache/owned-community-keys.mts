import { write } from '@data-stores/psql'
import { normalizeKey } from '@ts-shared/utils/strings'

/** Past this many communities the 1-hour cache TTL clears the rest. */
const OWNER_EVICTION_LIMIT = 1000

/**
 * The id and slug keys of the communities a user created, whose cached entries embed the owner's
 * username. Runs only on the primary after a username write, never on a read path.
 */
export async function getOwnedCommunityCacheKeys(ownerId: string): Promise<string[]> {
  const { rows } = await write<{ id: string; slug: string }>(
    `/* getOwnedCommunityCacheKeys */
    SELECT id, slug
    FROM communities
    WHERE created_by_id = $1 AND deleted_at IS NULL
    LIMIT ${OWNER_EVICTION_LIMIT}`,
    [ownerId],
  )
  return rows.flatMap(row => [normalizeKey(row.id), normalizeKey(row.slug)])
}
