import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { listProfileLinkImagePlacements, listProfileLinksByUserIds } from './profile-links-list.mts'
import type { ProfileLink } from './profile-links-types.mts'

type CachedProfileLink = Omit<ProfileLink, 'created_at' | 'updated_at' | 'image_placement'> & {
  created_at: Date | string
  updated_at: Date | string
}

/**
 * Profile links shared by every viewer, evicted by each profile-link write.
 *
 * `image_placement` stays out of the entry: it follows the asynchronous media-delivery registry and
 * legal withholding, so it is read live for links that have an image.
 */
export async function getProfileLinksCachedBatch(userIds: string[]): Promise<ProfileLink[][]> {
  let filled: ProfileLink[] = []
  const readLinks = caches.profile_links.cacheGetByAnyBatch<CachedProfileLink[]>(async ids => {
    // Fill from the primary so a lagging replica cannot repopulate an evicted entry.
    const links = await listProfileLinksByUserIds(ids, write)
    filled = links
    const byUser = Map.groupBy(links, link => link.user_id)
    return ids.map(id => (byUser.get(id) ?? []).map(({ image_placement, ...link }) => link))
  })
  const entries = await readLinks(userIds)

  // A fill already resolved placements; only entries served from Valkey need them.
  const placements = new Map(filled.map(link => [link.id, link.image_placement ?? null]))
  const unresolved = entries.flatMap(links =>
    (links ?? []).flatMap(link => (link.image_id && !placements.has(link.id) ? [link.id] : [])),
  )
  for (const [id, placement] of await listProfileLinkImagePlacements(unresolved))
    placements.set(id, placement)

  return entries.map(links =>
    (links ?? []).map(link => ({
      ...link,
      image_placement: placements.get(link.id) ?? null,
      created_at: new Date(link.created_at),
      updated_at: new Date(link.updated_at),
    })),
  )
}

export async function getProfileLinksCached(userId: string): Promise<ProfileLink[]> {
  const [links] = await getProfileLinksCachedBatch([userId])
  return links ?? []
}
