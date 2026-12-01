import createHttpError from 'http-errors'
import { isUUID } from '@modules/utils'
import { getCommunitiesByReferenceBatch } from '@services/communities/resolve-references'
import { getUrlsByReferenceBatch } from '@services/urls/resolve-references'
import { getUrlHostnamesByReferenceBatch } from '@services/urls-hostnames/resolve-references'
import { getUsersByReferenceBatch } from '@services/users/resolve-references'
import { isMalformedReference } from './malformed-reference.mts'
import { resolvePosts } from './resolve-post.mts'
import { resolveRssFeeds } from './resolve-rss-feed.mts'
import { resolveTopics } from './resolve-topic.mts'

type ResolvedReference = { id: string; slug: string | null }

/**
 * Resolves one entity type's references. Types other than topic, post, RSS feed, community,
 * user, URL and URL hostname stay id-only: a UUID passes through and anything else is missing.
 */
async function resolveTypedReferences(
  entityType: string,
  references: readonly string[],
): Promise<Array<ResolvedReference | null>> {
  if (entityType === 'topic') {
    return (await resolveTopics(references)).map(topic =>
      topic ? { id: topic.id, slug: topic.slug } : null,
    )
  }
  if (entityType === 'post') {
    return (await resolvePosts(references)).map(post =>
      post ? { id: post.id, slug: post.slug ?? null } : null,
    )
  }
  if (entityType === 'rss_feed') return resolveRssFeeds(references)
  if (entityType === 'community') return getCommunitiesByReferenceBatch(references)
  if (entityType === 'url') {
    return (await getUrlsByReferenceBatch(references)).map(url =>
      url ? { id: url.id, slug: null } : null,
    )
  }
  if (entityType === 'url_hostname') {
    return (await getUrlHostnamesByReferenceBatch(references)).map(hostname =>
      hostname ? { id: hostname.id, slug: null } : null,
    )
  }
  if (entityType === 'user') {
    return (await getUsersByReferenceBatch(references)).map(user =>
      user ? { id: user.id, slug: null } : null,
    )
  }
  return references.map(reference => {
    const trimmed = reference.trim()
    return isUUID(trimmed) ? { id: trimmed, slug: null } : null
  })
}

/**
 * One id per reference, in order. A UUID of any type but topic passes through with no query, so
 * an unknown or deleted UUID is left for the caller's own guard to answer. Topic UUIDs and every
 * other reference are looked up in one statement for the entity type, and null means it names
 * nothing.
 */
export async function canonicalEntityIds(
  entityType: string,
  references: readonly string[],
): Promise<Array<string | null>> {
  // A topic UUID is looked up too, in the same statement, so a merged topic's old id follows
  // the merge to its destination. An unknown or deleted topic UUID is still returned unchanged.
  const lookups = references.flatMap((reference, order) =>
    isUUID(reference.trim()) && entityType !== 'topic' ? [] : [{ reference, order }],
  )
  const resolved =
    lookups.length === 0
      ? []
      : await resolveTypedReferences(
          entityType,
          lookups.map(lookup => lookup.reference),
        )
  const idsByOrder = new Map(
    lookups.map(({ order }, index) => [order, resolved[index]?.id ?? null]),
  )
  return references.map((reference, order) => {
    const trimmed = reference.trim()
    return idsByOrder.get(order) ?? (isUUID(trimmed) ? trimmed : null)
  })
}

export type EntityReference = { entityType: string; reference: string }

/**
 * Ids for references of several entity types, in order, with one lookup statement per entity
 * type however many references it carries. Null means a reference names nothing.
 */
export async function canonicalEntityIdsByType(
  references: readonly EntityReference[],
): Promise<Array<string | null>> {
  const ordersByType = new Map<string, number[]>()
  for (const [order, { entityType }] of references.entries()) {
    ordersByType.set(entityType, [...(ordersByType.get(entityType) ?? []), order])
  }
  const ids = references.map((): string | null => null)
  await Promise.all(
    [...ordersByType].map(async ([entityType, orders]) => {
      // no-mistakes-disable-next-line query-reached-per-item: one lookup statement per entity type
      const resolved = await canonicalEntityIds(
        entityType,
        orders.map(order => references[order]!.reference),
      )
      for (const [index, order] of orders.entries()) ids[order] = resolved[index] ?? null
    }),
  )
  return ids
}

/**
 * Ids for references that may name nothing, such as a search filter that answers an empty page.
 * A value no identifier form of the type accepts answers 422 before any lookup, and a well-formed
 * value that names nothing is null. One lookup statement per entity type.
 */
export async function lookupEntityIds(
  references: readonly EntityReference[],
): Promise<Array<string | null>> {
  for (const { entityType, reference } of references) {
    if (isMalformedReference(entityType, reference.trim())) {
      const label = entityType.replaceAll('_', ' ')
      throw createHttpError(422, `Invalid ${label} identifier`)
    }
  }
  return canonicalEntityIdsByType(references)
}

/**
 * Ids for an API request. A UUID passes through and another identifier form resolves. A value no
 * identifier form of the type accepts answers 422, and a well-formed value that names nothing
 * answers 404, so a request never reaches the database with a value its column cannot hold.
 */
export async function requireEntityIds(references: readonly EntityReference[]): Promise<string[]> {
  const ids = await lookupEntityIds(references)
  return ids.map((id, index) => {
    if (id) return id
    const label = references[index]!.entityType.replaceAll('_', ' ')
    throw createHttpError(404, `${label.charAt(0).toUpperCase()}${label.slice(1)} not found`)
  })
}

/**
 * The id to pass to an existing guard. A reference that resolves uses that id, including a
 * merged topic's destination. A UUID that does not resolve is unchanged so a later guard can
 * answer not found. Anything else that does not resolve is missing.
 */
export async function canonicalEntityId(
  entityType: string,
  reference: string,
): Promise<string | null> {
  const [id] = await canonicalEntityIds(entityType, [reference])
  return id ?? null
}

/** Stand-in id for a natural key that did not resolve, so the existing guard answers as it does for a missing id. */
export const MISSING_REFERENCE_ID = '00000000-0000-4000-8000-000000000000'

export async function entityIdOrMissing(entityType: string, reference: string): Promise<string> {
  return (await canonicalEntityId(entityType, reference)) ?? MISSING_REFERENCE_ID
}

/** One lookup per entity type for the named fields present on the arguments. */
export async function resolveReferenceFields(
  args: Record<string, unknown>,
  fields: Readonly<Record<string, string>>,
): Promise<void> {
  const keysByType = new Map<string, string[]>()
  for (const [key, entityType] of Object.entries(fields)) {
    if (typeof args[key] !== 'string') continue
    const keys = keysByType.get(entityType) ?? []
    keys.push(key)
    keysByType.set(entityType, keys)
  }
  await Promise.all(
    [...keysByType].map(async ([entityType, keys]) => {
      // no-mistakes-disable-next-line query-reached-per-item: one lookup statement per entity type
      const ids = await canonicalEntityIds(
        entityType,
        keys.map(key => args[key] as string),
      )
      for (const [index, key] of keys.entries()) args[key] = ids[index] ?? MISSING_REFERENCE_ID
    }),
  )
}

/** The id for one API request reference, resolved as {@link requireEntityIds} does. */
export async function requireEntityId(entityType: string, reference: string): Promise<string> {
  const [id] = await requireEntityIds([{ entityType, reference }])
  return id!
}
