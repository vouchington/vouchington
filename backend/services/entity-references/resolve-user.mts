import { isUsername, isUUID } from '@modules/utils'
import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch'

export type UserReference = { id: string; slug: null }

/** User ids or usernames through the public user cache, which rechecks that the user is active. */
export async function resolveUsers(
  references: readonly string[],
): Promise<Array<UserReference | null>> {
  const lookups = references.flatMap((reference, order) => {
    const trimmed = reference.trim()
    return isUUID(trimmed) || isUsername(trimmed) ? [{ value: trimmed, order }] : []
  })
  const users =
    lookups.length === 0 ? [] : await getUserPublicByAnyCachedBatch(lookups.map(l => l.value))
  const usersByOrder = new Map(lookups.map(({ order }, index) => [order, users[index] ?? null]))
  return references.map((_reference, order) => {
    const user = usersByOrder.get(order)
    return user ? { id: user.id, slug: null } : null
  })
}
