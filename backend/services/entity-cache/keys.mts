import { read, withPrimaryReads, write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { normalizeKey } from '@ts-shared/utils/strings'
import { isUUID, isUsernameOrSlug } from '@modules/utils'
import { getCacheKeys } from './classify-cache-keys.mts'

export { getUrlCacheKeys, getUrlHostnameCacheKeys } from './url-keys.mts'
export { getCacheKeys } from './classify-cache-keys.mts'

// Eviction runs after the write commits. These lookups read the primary, because a lagging replica
// would miss the new slug or username, and that entry would then stay until its TTL ends.
export const getUserCacheKeys = async (...keys: unknown[]): Promise<string[]> => {
  const { ids, slugs } = getCacheKeys(keys)
  if (!(ids.size > 0 || slugs.size > 0)) return []
  const filters: string[] = []
  const values: unknown[] = []
  if (ids.size > 0) filters.push(`id = ANY($${values.push([...ids])})`)
  if (slugs.size > 0) filters.push(`LOWER(username) = ANY($${values.push([...slugs])})`)
  const { rows } = await withPrimaryReads(() =>
    read<{ id: string; username: string | null }>(
      `/* getUserCacheKeys */
    SELECT id, username
    FROM users
    WHERE ${filters.join(' OR ')}
  `,
      values,
    ),
  )
  for (const row of rows) {
    ids.add(normalizeKey(row.id))
    if (row.username) slugs.add(normalizeKey(row.username))
  }
  return [...ids, ...slugs]
}
export const getCommunityCacheKeys = async (...keys: unknown[]): Promise<string[]> => {
  const { ids, slugs } = getCacheKeys(keys)
  if (!(ids.size > 0 || slugs.size > 0)) return []
  const filters: string[] = []
  const values: unknown[] = []
  if (ids.size > 0) filters.push(`id = ANY($${values.push([...ids])}::uuid[])`)
  if (slugs.size > 0) filters.push(`slug = ANY($${values.push([...slugs])}::text[])`)
  // Removed rows still own cache keys; the primary read sees the row the caller just committed.
  const { rows } = await write<{ id: string; slug: string }>(
    `/* getCommunityCacheKeys */
    SELECT id, slug
    -- no-mistakes-disable-next-line postgres-bounded-statements -- Every filter is an ANY list of the caller's keys, and an invalidation must find all of their cache keys.
    FROM communities
    WHERE ${filters.join(' OR ')}
  `,
    values,
  )
  for (const row of rows) {
    ids.add(normalizeKey(row.id))
    slugs.add(normalizeKey(row.slug))
  }
  return [...ids, ...slugs]
}
export async function getTopicCacheKeys(...keys: unknown[]): Promise<string[]> {
  return (await getTopicAndFeedCacheKeys(...keys)).topicKeys
}

// A topic owns at most one live feed (idx_rss_feeds__topic_id__unique).
export async function getTopicAndFeedCacheKeys(...keys: unknown[]) {
  const feedIds = new Set<string>()
  const { ids, slugs } = getCacheKeys(keys)
  if (!(ids.size > 0 || slugs.size > 0)) return { topicKeys: namedKeys(keys), feedIds: [] }
  const lookups: string[] = []
  const values: unknown[] = []
  if (ids.size > 0)
    lookups.push(`SELECT id FROM topics WHERE id = ANY($${values.push([...ids])}::uuid[])`)
  const normalizedSlugs = [...slugs].map(normalizeKey)
  if (normalizedSlugs.length > 0) {
    const slugPosition = values.push(normalizedSlugs)
    lookups.push(`SELECT id FROM topics WHERE slug = ANY($${slugPosition}::text[])`)
    lookups.push(
      `SELECT topic_id AS id FROM topic_aliases WHERE alias = ANY($${slugPosition}::text[])`,
    )
  }
  const { rows } = await withPrimaryReads(() =>
    read<{ id: string; slug: string; name: string; alias: string | null; feed_id: string | null }>(
      `/* getTopicCacheKeys */
    WITH matched_topics AS (
      ${lookups.join(' UNION ')}
    ),
    related_topics AS (
      SELECT id FROM matched_topics
      UNION
      SELECT source_topic.id
      FROM topics source_topic
      JOIN matched_topics destination_topic ON destination_topic.id = source_topic.merged_into_topic_id
    )
    SELECT topic.id, topic.slug, topic.name, ta.alias, feed.id AS feed_id
    FROM related_topics
    JOIN topics topic ON topic.id = related_topics.id
    LEFT JOIN topic_aliases ta ON ta.topic_id = topic.id
    LEFT JOIN rss_feeds feed ON feed.topic_id = topic.id AND feed.deleted_at IS NULL
  `,
      values,
    ),
  )
  for (const row of rows) {
    ids.add(normalizeKey(row.id))
    slugs.add(normalizeKey(row.slug))
    slugs.add(normalizeKey(row.name))
    if (row.alias) slugs.add(normalizeKey(row.alias))
    if (row.feed_id) feedIds.add(row.feed_id)
  }

  // Callers pass a replaced name, which the database no longer holds, as a lowercased name key.
  for (const key of namedKeys(keys)) slugs.add(key)
  return { topicKeys: [...ids, ...slugs], feedIds: [...feedIds] }
}

function namedKeys(keys: unknown[]): string[] {
  const named: string[] = []
  for (const key of keys.flat(Infinity)) {
    if (typeof key !== 'string' || key.trim() === '') continue
    const normalized = normalizeKey(key)
    if (!isUUID(normalized) && !isUsernameOrSlug(normalized)) named.push(normalized)
  }
  return named
}

export const getPostCacheKeysWithOptions = async (
  options: QueryOptions,
  ...keys: unknown[]
): Promise<string[]> => {
  const { ids, slugs } = getCacheKeys(keys)
  if (!(ids.size > 0 || slugs.size > 0)) return []

  // Fetch all slugs for the given IDs and all IDs for the given slugs
  const filters: string[] = []
  const values: unknown[] = []
  if (ids.size > 0) filters.push(`post_id = ANY($${values.push([...ids])}::uuid[])`)
  if (slugs.size > 0) filters.push(`slug = ANY($${values.push([...slugs])})`)

  const query = options.readOnly === false ? write : read
  const { rows } = await query<{ post_id: string; slug: string }>(
    `/* getPostCacheKeys */
    SELECT post_id, slug
    -- no-mistakes-disable-next-line postgres-bounded-statements -- Every filter is an ANY list of the caller's keys, and an invalidation must find every slug those posts ever had.
    FROM post_slugs
    WHERE ${filters.join(' OR ')}
  `,
    values,
    options,
  )

  for (const row of rows) {
    ids.add(normalizeKey(row.post_id))
    slugs.add(normalizeKey(row.slug))
  }

  return [...ids, ...slugs]
}

export const getPostCacheKeys = (...keys: unknown[]): Promise<string[]> =>
  getPostCacheKeysWithOptions({ readOnly: false }, ...keys)

export const getElectionCacheKeys = (...keys: unknown[]): Promise<string[]> => {
  const { ids } = getCacheKeys(keys)
  return Promise.resolve([...ids])
}

export const getRssFeedItemCacheKeys = (...keys: unknown[]): Promise<string[]> => {
  // RSS feed items can only be looked up by ID, so just normalize the IDs
  const { ids } = getCacheKeys(keys)
  return Promise.resolve([...ids])
}

export const getRssFeedCacheKeys = (...keys: unknown[]): Promise<string[]> => {
  // RSS feeds can only be looked up by ID, so just normalize the IDs
  const { ids } = getCacheKeys(keys)
  return Promise.resolve([...ids])
}
