import { publicListCountsSql, type CommunityListItemCounts } from './list-items/get.mts'
import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID } from '@modules/utils'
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
export type CachedCommunity = CommunityWithOwner & { publicListCounts: CommunityListItemCounts }

export async function getCommunitiesByAnyBatch(
  identifiers: string[],
  options?: QueryOptions,
): Promise<Array<CachedCommunity | null>> {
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
    columns: sql`, `.append(publicListCountsSql(sql`c.id`)).append(' AS "publicListCounts"'),
    join: sql``,
  }).append(
    sql` WHERE c.deleted_at IS NULL AND (c.id = ANY(${ids}::uuid[]) OR c.slug = ANY(${slugs}::text[]))`,
  )
  const { rows } = await read(statement.text, statement.values, options)
  const byKey = new Map<string, CachedCommunity>()
  for (const row of rows as (CommunityRowWithOwner & {
    publicListCounts: CommunityListItemCounts
  })[]) {
    const community = { ...mapCommunityWithOwner(row), publicListCounts: row.publicListCounts }
    byKey.set(community.id, community)
    byKey.set(community.slug, community)
  }
  return keys.map(key => byKey.get(key) ?? null)
}
