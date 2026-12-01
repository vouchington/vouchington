import type { QueryOptions } from '@data-stores/psql/types'
import { caches } from '@services/entity-cache/caches'
import { getCommunitiesByAnyBatch } from './get-by-any-batch.mts'
import type { CommunityWithOwner } from './get-mapping.mts'

const getCommunitiesFromCache = caches.communities.cacheGetByAnyBatch(getCommunitiesByAnyBatch)

const DATE_FIELDS = [
  'member_invites_allowed_at',
  'post_approval_required_at',
  'trusted_at',
  'created_at',
  'updated_at',
  'deleted_at',
  'archived_at',
] as const

// The cache stores JSON, so timestamps come back as strings; callers receive the Date types.
function reviveDates(community: CommunityWithOwner | null | undefined): CommunityWithOwner | null {
  if (!community) return null
  const revived = { ...community }
  for (const field of DATE_FIELDS) {
    const value: Date | string | null = revived[field]
    if (typeof value === 'string') revived[field] = new Date(value) as never
  }
  return revived
}

/** Viewer-independent community (row, owner, image placements) by UUID id or slug, from Valkey. */
export async function getCommunityByAnyCachedBatch(
  identifiers: string[],
): Promise<Array<CommunityWithOwner | null>> {
  return (await getCommunitiesFromCache(identifiers)).map(reviveDates)
}

export async function getCommunityByAnyCached(identifier: string) {
  const [community] = await getCommunityByAnyCachedBatch([identifier])
  return community ?? null
}

/**
 * Reads through the entity cache unless the caller needs the primary or its own transaction, where
 * a cached snapshot would hide the caller's uncommitted or just-committed writes.
 */
export function getCommunitiesByAnyMaybeCached(
  identifiers: string[],
  options?: QueryOptions,
): Promise<Array<CommunityWithOwner | null>> {
  const needsLiveRead = options?.query || options?.client || options?.readOnly === false
  return needsLiveRead
    ? getCommunitiesByAnyBatch(identifiers, options)
    : getCommunityByAnyCachedBatch(identifiers)
}
