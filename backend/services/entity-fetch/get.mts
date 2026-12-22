// IMPORTANT: Use direct file imports here, NOT barrel imports.
// This module is re-exported from @services/entity-fetch, which many service
// modules import from. Using barrel imports here creates circular dependencies
// (e.g. elections-votes/post/index.mts → vote-stats.mts → @services/entity-fetch → this file).
import {
  assertUserIdOrSlug,
  getPrivateUserByAny,
  getPrivateUserRowByAny,
  getPublicUserByAny,
} from '@services/users/get'
import { getTopicByAnyWithRedirect } from '@services/topics/get'
import { getTopicsByAnyWithRedirectBatch } from '@services/topics/get-with-redirect-batch'
import { getTopicMetricsByAny } from '@services/topics/metrics'
import { getTopicMetricsByAnyBatch } from '@services/topics/metrics-batch'
import { getAgentModerationElectionsByIdBatch } from '@services/elections-votes/agent-moderation/get-election-batch'
import { getPostsByAnyBatch } from '@services/posts/get-batch'
import { getPostMetricsByAny } from '@services/posts/metrics'
import { getPostMetricsByAnyBatch } from '@services/posts/metrics-batch'
import { getRssFeedItemsByIdBatch } from '@services/rss-feed-items/get-batch'
import { getEntityRelationElectionsByTargetBatch } from '@services/elections-votes/entity-relation/get-election-batch'
import { getTopicElectionsByIdBatch } from '@services/elections-votes/topic/get-election-batch'
import { getHostnameElectionById } from '@services/elections-votes/hostname/get-election'
import { getHostnameElectionsByIdBatch } from '@services/elections-votes/hostname/get-election-batch'
import { getPostElectionById } from '@services/elections-votes/post/get-election'
import { getPostElectionsByIdBatch } from '@services/elections-votes/post/get-election-batch'
import { getRssFeedItemElectionsByIdBatch } from '@services/elections-votes/rss-feed-item/get-election-batch'
import { getUrlsByIdBatch } from '@services/urls/get-batch'
import { getUrlByAnyCached } from '@services/urls/get'
import { getCanonicalUrlsByAnyBatch } from '@services/urls/get-canonical-batch'
import { getCanonicalRssFeedsByAnyBatch } from '@services/rss-feeds/get-canonical-batch'
import { getUrlHostnameByAny } from '@services/urls-hostnames/get'
import { getUrlHostnamesByAnyBatch } from '@services/urls-hostnames/get-batch'
import { caches } from '@services/entity-cache/caches'

// deleteUser clears these entries after its commit, so a hit needs no live deletion recheck.
// A miss fills from the primary: a lagging replica would otherwise re-cache the deleted user
// right after the invalidation and serve it until the TTL.
const getCachedPrivateRow = caches.users_private.cacheGetByAny(async identifier => {
  // Start the trust window before the query so a late fill cannot extend it.
  const trustUntil = Date.now() + caches.users_private.ttl * 1000
  const row = await getPrivateUserRowByAny(identifier, { readOnly: false })
  if (!row) return null
  const { entitlement_ends_at_ms: deadline, ...user } = row
  return { ...user, trustUntil: Math.min(trustUntil, deadline ?? trustUntil) }
})

export async function getUserPrivateByAnyCached(identifier: string) {
  const row = await getCachedPrivateRow(identifier)
  // A ready Bloom filter can omit a newly committed account. Only the primary
  // can confirm deletion before a request discards its authentication cookies.
  if (!row) return getPrivateUserByAny(identifier, { readOnly: false })
  const { trustUntil, ...user } = row
  // A family entitlement can lapse without a provider write. Recheck on the primary
  // even if Valkey cannot remove the expired projection.
  if (Date.now() < trustUntil) return user
  return getPrivateUserByAny(identifier, { readOnly: false })
}

export const getUserPublicByAnyCached = caches.users_public.cacheGetByAny(identifier =>
  getPublicUserByAny(identifier, { readOnly: false }),
)
export function getUserPublicByIdOrSlugCached(idOrSlug: string) {
  assertUserIdOrSlug(idOrSlug)
  return getUserPublicByAnyCached(idOrSlug)
}
export { getUserPublicByAnyCachedBatch } from '@services/users/get-public-cached'

export { getTopicByAnyCached, getTopicByAnyCachedBatch } from '@services/topics/get-cached'
export const getTopicByAnyWithRedirectCached =
  caches.topics_with_redirect.cacheGetByAny(getTopicByAnyWithRedirect)
export const getTopicByAnyWithRedirectCachedBatch = caches.topics_with_redirect.cacheGetByAnyBatch(
  getTopicsByAnyWithRedirectBatch,
)
export const getTopicMetricsByAnyCached = caches.topic_metrics.cacheGetByAny(getTopicMetricsByAny)
export const getTopicMetricsByAnyCachedBatch =
  caches.topic_metrics.cacheGetByAnyBatch(getTopicMetricsByAnyBatch)
export const getAgentModerationElectionByIdCachedBatch =
  caches.agent_moderation_elections.cacheGetByAnyBatch(getAgentModerationElectionsByIdBatch)
export { getPostByAnyCached } from '@services/posts/get-cached'
export const getPostByAnyCachedBatch = caches.posts.cacheGetByAnyBatch(getPostsByAnyBatch)
export const getPostMetricsByAnyCached = caches.post_metrics.cacheGetByAny(getPostMetricsByAny)
export const getPostMetricsByAnyCachedBatch =
  caches.post_metrics.cacheGetByAnyBatch(getPostMetricsByAnyBatch)
export const getEntityRelationElectionByTargetCachedBatch =
  caches.entity_relation_elections.cacheGetByAnyBatch(getEntityRelationElectionsByTargetBatch)
export const getRssFeedItemByIdCachedBatch =
  caches.rss_feed_items.cacheGetByAnyBatch(getRssFeedItemsByIdBatch)
export { getUrlByAnyCached }
/** The stored URL's id and hostname id for a URL id or URL text. Hostname visibility is the caller's check. */
export const getCanonicalUrlByAnyCachedBatch = caches.canonical_urls.cacheGetByAnyBatch(
  getCanonicalUrlsByAnyBatch,
)
/** The canonical RSS feed's id for a feed id or feed URL. */
export const getCanonicalRssFeedByAnyCachedBatch = caches.canonical_rss_feeds.cacheGetByAnyBatch(
  getCanonicalRssFeedsByAnyBatch,
)
export const getUrlHostnameByAnyCached = caches.url_hostnames.cacheGetByAny(getUrlHostnameByAny)
export const getUrlHostnameByAnyCachedBatch =
  caches.url_hostnames.cacheGetByAnyBatch(getUrlHostnamesByAnyBatch)
export const getTopicElectionByIdCachedBatch = caches.topic_elections.cacheGetByAnyBatch(
  getTopicElectionsByIdBatch,
)
export const getHostnameElectionByIdCached =
  caches.hostname_elections.cacheGetByAny(getHostnameElectionById)
export const getHostnameElectionByIdCachedBatch = caches.hostname_elections.cacheGetByAnyBatch(
  getHostnameElectionsByIdBatch,
)
export const getPostElectionByIdCached = caches.post_elections.cacheGetByAny(getPostElectionById)
export const getPostElectionByIdCachedBatch =
  caches.post_elections.cacheGetByAnyBatch(getPostElectionsByIdBatch)
export const getRssFeedItemElectionByIdCachedBatch =
  caches.rss_feed_item_elections.cacheGetByAnyBatch(getRssFeedItemElectionsByIdBatch)

const getCachedUrls = caches.urls.cacheGetByAnyBatch(getUrlsByIdBatch)

/** URL identity is cached; the nested hostname comes from the hostname cache, which writes evict. */
export async function getUrlsByIdCachedBatch(ids: string[]) {
  const urls = await getCachedUrls(ids.map(id => id.toLowerCase()))
  const hosts = await getUrlHostnameByAnyCachedBatch([
    ...new Set(urls.flatMap(url => (url ? [url.hostname.id] : []))),
  ])
  const hostsById = new Map(hosts.flatMap(host => (host ? [[host.id, host] as const] : [])))
  return urls.map(url => {
    const host = url && hostsById.get(url.hostname.id)
    if (!url || !host) return null
    const { publicly_introduced_at: _introducedAt, ...hostname } = host
    return { ...url, hostname: { ...url.hostname, ...hostname } }
  })
}

/** Use the hostname cache for mutable policy, never the URL snapshot. */
export async function getUrlSummariesByIdCachedBatch(ids: string[], canSeeModeration: boolean) {
  const rows = await getCachedUrls(ids.map(id => id.toLowerCase()))
  const urls = rows.flatMap(row => (row ? [row] : []))
  const hosts = await getUrlHostnameByAnyCachedBatch([...new Set(urls.map(url => url.hostname.id))])
  const visible = new Set(
    hosts.flatMap(host => (host && (canSeeModeration || !host.is_blocked) ? [host.id] : [])),
  )
  return urls.flatMap(url => (visible.has(url.hostname.id) ? [{ id: url.id, url: url.url }] : []))
}
