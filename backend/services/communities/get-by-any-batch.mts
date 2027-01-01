import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
import { caches } from '@services/entity-cache/caches'
import sql from 'sql-template-strings'
import { selectCommunityWithOwner } from './select-community.mts'
import {
  mapCommunityWithOwner,
  type CommunityRowWithOwner,
  type CommunityWithOwner,
} from './get-mapping.mts'

/**
 * True when the caller needs the primary or its own transaction, where a cached snapshot would
 * hide the caller's uncommitted or just-committed writes.
 */
export function needsLiveRead(options?: QueryOptions): boolean {
  return Boolean(options?.query || options?.client || options?.readOnly === false)
}

/**
 * The one community read by UUID id or lower-cased slug: one statement for any number of
 * identifiers, results aligned to the input order, null for a missing or deleted community.
 */
export async function getCommunitiesByAnyBatch(
  identifiers: string[],
  options?: QueryOptions,
): Promise<Array<CommunityWithOwner | null>> {
  if (identifiers.length === 0) return []
  const keys = identifiers.map(identifier => identifier.trim().toLowerCase())
  const ids = [...new Set(keys.filter(isUUID))]
  const slugs = [...new Set(keys.filter(key => !isUUID(key)))]
  // Cache fills, caller-owned reads and the two key kinds are different statements, so a request
  // that resolves one community by slug and again by id is not reported as one repeated query.
  const live = needsLiveRead(options)
  const select = live
    ? sql`/* getCommunitiesByAnyLive */ SELECT `
    : slugs.length === 0
      ? sql`/* getCommunitiesByAnyIds */ SELECT `
      : ids.length === 0
        ? sql`/* getCommunitiesByAnySlugs */ SELECT `
        : sql`/* getCommunitiesByAnyBatch */ SELECT `
  const statement = selectCommunityWithOwner(select, {
    columns: sql`, u.deleted_at IS NOT NULL AS owner_deleted`,
    join: sql``,
  }).append(
    sql` WHERE c.deleted_at IS NULL AND (c.id = ANY(${ids}::uuid[]) OR c.slug = ANY(${slugs}::text[]))`,
  )
  const { rows } = await read<CommunityRowWithOwner & { owner_deleted: boolean }>(
    statement.text,
    statement.values,
    options,
  )
  const byKey = new Map<string, CommunityWithOwner>()
  for (const { owner_deleted, ...row } of rows) {
    const community = mapCommunityWithOwner(row)
    // Final purge removes the creator without writing the communities they created.
    // Keep the current projection for this reader, but never cache it across purge.
    if (!live && owner_deleted) caches.communities.skipBatchFill(community)
    byKey.set(community.id, community)
    byKey.set(community.slug, community)
  }
  return keys.map(key => byKey.get(key) ?? null)
}
