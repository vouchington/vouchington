import { isUUID } from '@modules/utils'
import { parseBooleanish, parseStringArray } from '@ts-shared/utils/query'
import createHttpError from 'http-errors'
import { lookupEntityIds } from '@services/entity-references'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

export function extractIdentifier(
  query: Record<string, unknown>,
  param: string,
): string | undefined {
  return query[param] ? stringFromUnknown(query[param]) : undefined
}

export function extractIdentifiers(
  query: Record<string, unknown>,
  params: string[],
  max: number,
  { preserveCase = false }: { preserveCase?: boolean } = {},
): string[] {
  const identifiers = params.flatMap(p =>
    parseStringArray(query[p]).map(s => (preserveCase ? s.trim() : s.trim().toLowerCase())),
  )
  const unique = [...new Set(identifiers)]
  if (unique.length > max) {
    throw createHttpError(422, `Too many ${params[0]} identifiers (max ${max})`)
  }
  return unique
}

export function extractRssFeedItemId(
  query: Record<string, unknown>,
  param: string,
): string | undefined {
  const value = query[param] ? stringFromUnknown(query[param]).trim() : undefined
  if (value !== undefined && !isUUID(value)) {
    throw createHttpError(422, 'similar_rss_feed_item must be a valid UUID')
  }
  return value
}

export function checkShouldReturnEmpty(
  singles: Array<{ identifier: string | undefined; resolved: string | null | undefined }>,
  multis: Array<{ identifiers: string[]; resolved: (string | null)[] }>,
): boolean {
  for (const { identifier, resolved } of singles) {
    if (identifier !== undefined && !resolved) return true
  }
  for (const { identifiers, resolved } of multis) {
    if (identifiers.length > 0 && resolved.some(id => !id)) return true
  }
  return false
}

export type FilterIdentifiers = { entityType: string; identifiers: readonly string[] }

/**
 * Ids for the identifiers of every filter, one array per group in the order given. A value no
 * identifier form accepts answers 422, and a value that names nothing is null. Groups of the
 * same entity type share one lookup statement.
 */
export async function resolveFilterIds(
  groups: readonly FilterIdentifiers[],
): Promise<Array<Array<string | null>>> {
  const ids = await lookupEntityIds(
    groups.flatMap(({ entityType, identifiers }) =>
      identifiers.map(reference => ({ entityType, reference })),
    ),
  )
  let offset = 0
  return groups.map(({ identifiers }) => {
    const resolved = ids.slice(offset, offset + identifiers.length)
    offset += identifiers.length
    return resolved
  })
}

/** An optional single identifier as a group of zero or one. */
export function optionalIdentifier(identifier: string | undefined): string[] {
  return identifier ? [identifier] : []
}

/** A boolean query value where the literal `null` means "unset"; absent stays undefined. */
export function parseNullableBooleanish(value: unknown): boolean | null | undefined {
  if (typeof value === 'string' && value.toLowerCase() === 'null') return null
  return value === undefined ? undefined : parseBooleanish(value)
}
