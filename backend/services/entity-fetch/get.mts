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
import { getUrlByAnyCached, withCachedHostname } from '@services/urls/get'
import { getCanonicalUrlsByAnyBatch } from '@services/urls/get-canonical-batch'
import { getCanonicalRssFeedsByAnyBatch } from '@services/rss-feeds/get-canonical-batch'
import {
  getUrlHostnameByAnyCached,
  getUrlHostnameByAnyCachedBatch,
} from '@services/urls-hostnames/get-cached'
import { caches } from '@services/entity-cache/caches'
import { fillFromPrimary } from '@services/entity-cache/fill-from-primary'
import type { ViewHostname } from '@services/urls-hostnames/types'

// finishUserDeletion clears these entries after its commit, so a hit needs no live deletion recheck.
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
export const getTopicByAnyWithRedirectCached = caches.topics_with_redirect.cacheGetByAny(
  fillFromPrimary((id: string) => getTopicByAnyWithRedirect(id)),
)
export const getTopicByAnyWithRedirectCachedBatch = caches.topics_with_redirect.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getTopicsByAnyWithRedirectBatch(ids)),
)
// Filled from the primary: the topic page decides indexability from these counts.
export const getTopicMetricsByAnyCached = caches.topic_metrics.cacheGetByAny((idOrSlug: string) =>
  getTopicMetricsByAny(idOrSlug, { readOnly: false }),
)
export const getTopicMetricsByAnyCachedBatch = caches.topic_metrics.cacheGetByAnyBatch(
  (idsOrSlugs: string[]) => getTopicMetricsByAnyBatch(idsOrSlugs, { readOnly: false }),
)
export const getAgentModerationElectionByIdCachedBatch =
  caches.agent_moderation_elections.cacheGetByAnyBatch(
    fillFromPrimary((ids: string[]) => getAgentModerationElectionsByIdBatch(ids)),
  )
export { getPostByAnyCached } from '@services/posts/get-cached'
export const getPostByAnyCachedBatch = caches.posts.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getPostsByAnyBatch(ids)),
)
export const getPostMetricsByAnyCached = caches.post_metrics.cacheGetByAny(
  fillFromPrimary((id: string) => getPostMetricsByAny(id)),
)
export const getPostMetricsByAnyCachedBatch = caches.post_metrics.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getPostMetricsByAnyBatch(ids)),
)
export const getEntityRelationElectionByTargetCachedBatch =
  caches.entity_relation_elections.cacheGetByAnyBatch(
    fillFromPrimary(getEntityRelationElectionsByTargetBatch),
  )
export const getRssFeedItemByIdCachedBatch = caches.rss_feed_items.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getRssFeedItemsByIdBatch(ids)),
)
export { getUrlByAnyCached }
/** The stored URL's id and hostname text for a URL id or URL text. Hostname visibility is the caller's check. */
export const getCanonicalUrlByAnyCachedBatch = caches.canonical_urls.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getCanonicalUrlsByAnyBatch(ids)),
)
/** The canonical RSS feed's id for a feed id or feed URL. */
export const getCanonicalRssFeedByAnyCachedBatch = caches.canonical_rss_feeds.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getCanonicalRssFeedsByAnyBatch(ids)),
)
export { getUrlHostnameByAnyCached, getUrlHostnameByAnyCachedBatch }
export const getTopicElectionByIdCachedBatch = caches.topic_elections.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getTopicElectionsByIdBatch(ids)),
)
export const getHostnameElectionByIdCached = caches.hostname_elections.cacheGetByAny(
  fillFromPrimary((id: string) => getHostnameElectionById(id)),
)
export const getHostnameElectionByIdCachedBatch = caches.hostname_elections.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getHostnameElectionsByIdBatch(ids)),
)
export const getPostElectionByIdCached = caches.post_elections.cacheGetByAny(
  fillFromPrimary((id: string) => getPostElectionById(id)),
)
export const getPostElectionByIdCachedBatch = caches.post_elections.cacheGetByAnyBatch(
  fillFromPrimary((ids: string[]) => getPostElectionsByIdBatch(ids)),
)
export const getRssFeedItemElectionByIdCachedBatch =
  caches.rss_feed_item_elections.cacheGetByAnyBatch(
    fillFromPrimary((ids: string[]) => getRssFeedItemElectionsByIdBatch(ids)),
  )

// Misses fill from the primary: a lagging replica would re-cache the row a write just evicted.
const getCachedUrls = caches.urls.cacheGetByAnyBatch((ids: string[]) =>
  getUrlsByIdBatch(ids, { readOnly: false }),
)

/**
 * URL identity is cached; the nested hostname comes from the hostname cache, which writes evict.
 * Pass `knownHosts` for hostnames the request already read, so they are not read again.
 */
export async function getUrlsByIdCachedBatch(ids: string[], knownHosts: ViewHostname[] = []) {
  const urls = await getCachedUrls(ids.map(id => id.toLowerCase()))
  const hostsById = new Map(knownHosts.map(host => [host.id, host]))
  const hosts = await getUrlHostnameByAnyCachedBatch([
    ...new Set(
      urls.flatMap(url => (url && !hostsById.has(url.hostname.id) ? [url.hostname.id] : [])),
    ),
  ])
  for (const host of hosts) if (host) hostsById.set(host.id, host)
  return urls.map(url => {
    const host = url && hostsById.get(url.hostname.id)
    return url && host ? withCachedHostname(url, host) : null
  })
}

export async function getUrlSummariesByIdCachedBatch(ids: string[], canSeeModeration: boolean) {
  const urls = await getUrlsByIdCachedBatch(ids)
  return urls.flatMap(url =>
    url && (canSeeModeration || !url.hostname.is_blocked) ? [{ id: url.id, url: url.url }] : [],
  )
}
