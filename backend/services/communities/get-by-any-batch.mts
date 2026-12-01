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
  const statement = selectCommunityWithOwner(sql`/* getCommunitiesByAnyBatch */ SELECT `).append(
    sql` WHERE c.deleted_at IS NULL AND (c.id = ANY(${ids}::uuid[]) OR c.slug = ANY(${slugs}::text[]))`,
  )
  const { rows } = await read(statement.text, statement.values, options)
  const byKey = new Map<string, CommunityWithOwner>()
  for (const row of rows as CommunityRowWithOwner[]) {
    const community = mapCommunityWithOwner(row)
    byKey.set(community.id, community)
    byKey.set(community.slug, community)
  }
  return keys.map(key => byKey.get(key) ?? null)
}
