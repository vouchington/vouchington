import { Batch } from '@valkey/valkey-glide'
import { cacheValkeyClient } from '@data-stores/valkey/clients'
import { loadScript, registerScript } from '@data-stores/valkey/scripts'
import { recentlyViewedEntityTypes, type RecentlyViewedEntityType } from './types.mts'
import { stringFromUnknown } from '@ts-shared/utils/string-from-unknown'

const NAMESPACE = 'recently-viewed'
const TTL_SECONDS = 60 * 60 * 24 * 30 // 30 days
export const RECENTLY_VIEWED_ZSET_LIMIT = 1000
const mergeRecentlyViewedScript = registerScript(loadScript('merge.lua', import.meta.url))
const upsertRecentlyViewedScript = registerScript(loadScript('upsert.lua', import.meta.url))
const searchRecentlyViewedScript = registerScript(loadScript('search.lua', import.meta.url))
const searchRecentlyViewedPageScript = registerScript(
  loadScript('search-page.lua', import.meta.url),
)

type RecentlyViewedPageRow = { id: string; score: number }

function getSessionKey(entityType: RecentlyViewedEntityType, sessionId: string): string {
  return `${NAMESPACE}:session:${entityType}:${sessionId}`
}

function getUserKey(entityType: RecentlyViewedEntityType, userId: string): string {
  return `${NAMESPACE}:user:${entityType}:${userId}`
}

export type RecentlyViewedOwner = string | { sessionId: string }

function getOwnerKey(entityType: RecentlyViewedEntityType, owner: RecentlyViewedOwner): string {
  return typeof owner === 'string'
    ? getUserKey(entityType, owner)
    : getSessionKey(entityType, owner.sessionId)
}

function getTransferKey(sessionId: string): string {
  return `${NAMESPACE}:transfer:${sessionId}`
}

export async function mergeRecentlyViewed(
  userId: string,
  sessionId: string,
  cutoff = performance.timeOrigin + performance.now(),
): Promise<void> {
  const keys = recentlyViewedEntityTypes.flatMap(type => [
    getSessionKey(type, sessionId),
    getUserKey(type, userId),
  ])
  await cacheValkeyClient.invokeScript(mergeRecentlyViewedScript, {
    keys: [getTransferKey(sessionId), ...keys],
    args: [String(TTL_SECONDS), String(RECENTLY_VIEWED_ZSET_LIMIT), userId, String(cutoff)],
  })
}

/**
 * Record views in the supplied session and/or user sets in observation order.
 * After a session transfers, anonymous requests started before the cutoff write
 * to the account instead. Later anonymous writes for that session are ignored.
 */
export async function upsertRecentlyViewed(
  entityType: RecentlyViewedEntityType,
  entityId: string | readonly string[],
  sessionId: string | null,
  userId: string | null,
  requestStartedAt = performance.timeOrigin + performance.now(),
): Promise<void> {
  const keys: string[] = []

  if (sessionId) {
    keys.push(getSessionKey(entityType, sessionId))
  }

  if (userId) {
    keys.push(getUserKey(entityType, userId))
  }

  if (keys.length === 0) return

  const ids = typeof entityId === 'string' ? [entityId] : entityId
  if (!ids.length) return
  if (sessionId && !userId) keys.push(getTransferKey(sessionId))
  await cacheValkeyClient.invokeScript(upsertRecentlyViewedScript, {
    keys,
    args: [
      String(TTL_SECONDS),
      String(RECENTLY_VIEWED_ZSET_LIMIT),
      sessionId && !userId ? String(requestStartedAt) : '',
      getUserKey(entityType, ''),
      ...ids,
    ],
  })
}

/**
 * Retrieve the most recently viewed entity IDs for the given session / user.
 * When userId is provided, merges session and user ZSETs and deduplicates by
 * keeping the highest score (most recent view) per entity.
 * When sessionId is null or empty string, queries only the user ZSET.
 */
export async function searchRecentlyViewed(
  entityType: RecentlyViewedEntityType,
  sessionId: string | null,
  userId: string | null,
  limit: number = RECENTLY_VIEWED_ZSET_LIMIT,
): Promise<string[]> {
  const effectiveLimit = Math.min(limit, RECENTLY_VIEWED_ZSET_LIMIT)

  if (!userId && !sessionId) return []

  const keys: string[] = []
  if (!userId) {
    keys.push(getSessionKey(entityType, sessionId!))
  } else if (!sessionId) {
    keys.push(getUserKey(entityType, userId))
  } else {
    keys.push(getSessionKey(entityType, sessionId), getUserKey(entityType, userId))
  }

  const results = await cacheValkeyClient.invokeScript(searchRecentlyViewedScript, {
    keys,
    args: [String(effectiveLimit), String(RECENTLY_VIEWED_ZSET_LIMIT)],
  })
  return Array.isArray(results) ? results.map(String) : []
}

export async function searchRecentlyViewedPage(
  entityType: RecentlyViewedEntityType,
  owner: RecentlyViewedOwner,
  limit: number,
  after?: RecentlyViewedPageRow,
): Promise<RecentlyViewedPageRow[]> {
  const results = await cacheValkeyClient.invokeScript(searchRecentlyViewedPageScript, {
    keys: [getOwnerKey(entityType, owner)],
    args: [
      String(Math.min(limit, RECENTLY_VIEWED_ZSET_LIMIT)),
      String(RECENTLY_VIEWED_ZSET_LIMIT),
      after ? String(after.score) : '',
      after?.id ?? '',
    ],
  })
  if (!Array.isArray(results)) return []

  const rows: RecentlyViewedPageRow[] = []
  for (let index = 0; index < results.length; index += 2) {
    rows.push({ id: stringFromUnknown(results[index]), score: Number(results[index + 1]) })
  }
  return rows
}

/** Read all three profile totals together. Each set retains at most RECENTLY_VIEWED_ZSET_LIMIT IDs. */
export async function countRecentlyViewed(owner: RecentlyViewedOwner) {
  const batch = new Batch(false)
    .zcard(getOwnerKey('topic', owner))
    .zcard(getOwnerKey('rss_feed_item', owner))
    .zcard(getOwnerKey('rss_feed', owner))
  const [topic, rssFeedItem, rssFeed] = (await cacheValkeyClient.exec(batch, true)) ?? []
  if (typeof topic !== 'number' || typeof rssFeedItem !== 'number' || typeof rssFeed !== 'number')
    throw new Error('Missing recently viewed counts')
  return { topic, rssFeedItem, rssFeed }
}
