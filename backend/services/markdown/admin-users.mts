import { caches } from '@services/entity-cache/caches'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

type EntityWithCreatorId = { created_by_id?: string | null } | null | undefined
type EntityWithCreator =
  | {
      created_by?: { id: string } | null
    }
  | null
  | undefined
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Extracts the set of admin user IDs from entities that have a `created_by_id`.
 * Shares the author role cache with embedded creators.
 */
export async function getAdminUserIdsFromPosts(posts: EntityWithCreatorId[]): Promise<Set<string>> {
  const creatorIds = [
    ...new Set(
      posts.flatMap(p =>
        p != null && typeof p.created_by_id === 'string' && p.created_by_id.length > 0
          ? [p.created_by_id]
          : [],
      ),
    ),
  ]

  if (creatorIds.length === 0) return new Set()

  return getAdminUserIdsByIds(creatorIds)
}

/**
 * Extracts the set of admin user IDs from entities that have an embedded `created_by` user.
 * Caches roles separately so public embedded user payloads do not need to expose roles.
 */
export async function getAdminUserIdsFromEntities(
  entities: EntityWithCreator[],
): Promise<Set<string>> {
  const creatorIds = [
    ...new Set(
      entities.flatMap(entity =>
        entity?.created_by?.id && entity.created_by.id.length > 0 ? [entity.created_by.id] : [],
      ),
    ),
  ]
  return getAdminUserIdsByIds(creatorIds)
}

// Fill from the primary so a replica cannot repopulate an evicted role after a grant or deletion.
const getAdminFlags = caches.markdown_admin.cacheGetByAnyBatch(async (validUserIds: string[]) => {
  // ast-grep-ignore: backend-no-stored-role-read -- describes the content author, not the requester
  const { rows } = await write<{ user_id: string }>(sql`/* getAdminUserIdsByIds */
    SELECT user_roles.user_id
    FROM user_roles
    JOIN users ON users.id = user_roles.user_id
    JOIN user_role_types ON user_role_types.id = user_roles.role_type_id
    WHERE user_roles.user_id = ANY(${validUserIds}::uuid[])
      AND users.deleted_at IS NULL
      AND user_role_types.slug = 'administrator'
  `)
  const admins = new Set(rows.map(row => row.user_id))
  return validUserIds.map(id => admins.has(id))
})

async function getAdminUserIdsByIds(userIds: string[]): Promise<Set<string>> {
  const validUserIds = userIds.flatMap(id => (uuidPattern.test(id) ? [id.toLowerCase()] : []))
  if (validUserIds.length === 0) return new Set()
  const flags = await getAdminFlags(validUserIds)
  return new Set(validUserIds.filter((_, index) => flags[index]))
}
