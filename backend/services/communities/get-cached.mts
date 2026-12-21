import type { QueryOptions } from '@data-stores/psql/types'
import { caches } from '@services/entity-cache/caches'
import {
  getCommunitiesByAnyBatch,
  needsLiveRead,
  type CachedCommunity,
} from './get-by-any-batch.mts'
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
function reviveDates(entry: CachedCommunity | null | undefined): CommunityWithOwner | null {
  if (!entry) return null
  const { publicListCounts: _counts, ...revived } = entry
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

export async function getCachedCommunityWithCounts(identifier: string) {
  const [entry] = await getCommunitiesFromCache([identifier])
  const community = reviveDates(entry)
  return entry && community ? { community, publicListCounts: entry.publicListCounts } : null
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
  return needsLiveRead(options)
    ? getCommunitiesByAnyBatch(identifiers, options).then(rows => rows.map(reviveDates))
    : getCommunityByAnyCachedBatch(identifiers)
}
