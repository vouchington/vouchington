import { read } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { isUUID, isUsername } from '@modules/utils'
import type { PrivateUser, UserMetrics } from '@services/users/types'
import createError from 'http-errors'
import { getUserBookmarkCounts } from '@services/bookmarks/counts'
import { getUserPostTypeFacets } from '@services/posts/search/get-facets'
import { countUserMemberCommunities } from '@services/communities/members/member-communities'
import { currentUserCanAccessUser, isAdminUser } from '@services/users/authorization'
import type { CappedCount } from '@services/users/profile-count-cap'
import { getPrivateCounts } from './metrics-private-counts.mts'
import {
  getMetricsCollectionVisibility,
  type CollectionSettings,
} from './metrics-collection-visibility.mts'
import { caches } from '@services/entity-cache/caches'
import { getUserCacheKeys } from '@services/entity-cache/keys'
import onError from '@modules/on-error'

type GetUserMetricsOptions = QueryOptions & {
  currentUser?: PrivateUser
}

type UserMetricsRow = CollectionSettings & { id: string; deleted_at: Date | null }

async function getSharedMetrics(idOrUsername: string, options: QueryOptions = {}) {
  const row = await getUserMetricsRowByAny(idOrUsername, options)
  if (!row) return null
  if (row.deleted_at) throw createError(404, 'User not found')
  const [bookmarkCounts, postTypeFacets, communitiesMemberCount] = await Promise.all([
    getUserBookmarkCounts(row.id),
    getUserPostTypeFacets(row.id),
    countUserMemberCommunities(row.id, options),
  ])
  const zero = { count: 0, capped: false }
  const { bookmarks, bookmarkers } = bookmarkCounts
  const capped = {
    reviews: postTypeFacets.review,
    discussions: postTypeFacets.discussion,
    comments: postTypeFacets.comment,
    communities_member: communitiesMemberCount,
    users_following: bookmarks.users.follow ?? zero,
    users_followers: bookmarkers.follow ?? zero,
    topics_following: bookmarks.topics.follow ?? zero,
    rss_feeds_following: bookmarks.rss_feeds.follow ?? zero,
  }
  return {
    id: row.id,
    count: mapCappedCounts(capped, value => value.count),
    count_capped: mapCappedCounts(capped, value => value.capped),
    anonymousVisibility: await getMetricsCollectionVisibility(undefined, row.id, row),
  }
}

// See docs/overview/architecture/reference-tier-3-backend-valkey-cache.md for the two cache shapes.
const readSharedMetrics = caches.user_metrics.cacheGetByAny(getSharedMetrics)

export async function getUserMetricsByAnyCached(
  id: string,
  currentUser?: PrivateUser,
): Promise<UserMetrics | null> {
  const [shared, visibility] = await Promise.all([
    readSharedMetrics(id),
    currentUser && !currentUserCanAccessUser(currentUser, id)
      ? getMetricsCollectionVisibility(currentUser, id)
      : undefined,
  ])
  if (!shared) return null
  return buildUserMetrics(
    shared,
    currentUser,
    visibility,
    isAdminUser(currentUser ?? null) ? {} : undefined,
  )
}

export async function getUserProfileMetricsByAny(
  idOrUsername: string,
  options: GetUserMetricsOptions = {},
): Promise<UserMetrics | null> {
  const { currentUser, ...queryOptions } = options
  const shared = await getSharedMetrics(idOrUsername, queryOptions)
  if (!shared) return null
  const visibility =
    currentUser && !currentUserCanAccessUser(currentUser, shared.id)
      ? await getMetricsCollectionVisibility(currentUser, shared.id)
      : undefined
  return buildUserMetrics(shared, currentUser, visibility, queryOptions)
}

// Split from @services/entity-cache/refresh.mts's `refresh.user_metrics`: entity-cache must not
// import @services/users/metrics (that direction would create a users<->entity-cache cycle since
// entity-cache already depends on users for get.mts's getPrivateUserByAny/getPublicUserByAny).
export const refreshUserMetricsCache = wrapRefresh(async (...keys: unknown[]): Promise<void> => {
  const cacheKeys = await getUserCacheKeys(...keys)
  if (cacheKeys.length > 0) {
    // Only an owner's request fills the private cache.
    await Promise.all([
      caches.user_metrics.refreshById(cacheKeys, getSharedMetrics),
      caches.user_metrics_owner.invalidateCacheGetByAny(...cacheKeys),
    ])
  }
})

async function buildUserMetrics(
  shared: NonNullable<Awaited<ReturnType<typeof getSharedMetrics>>>,
  currentUser: PrivateUser | undefined,
  visibility: Awaited<ReturnType<typeof getMetricsCollectionVisibility>> | undefined,
  queryOptions: QueryOptions | undefined,
): Promise<UserMetrics> {
  const { id } = shared
  const privileged = currentUserCanAccessUser(currentUser ?? null, id)
  const collectionVisibility = privileged
    ? { follows: true, followers: true, topicFollows: true, rssFeedFollows: true }
    : (visibility ?? shared.anonymousVisibility)
  // Mask copies so a restricted response never mutates another audience's cache entry.
  const counts = { ...shared.count }
  const countsCapped = { ...shared.count_capped }
  function hide(key: keyof UserMetrics['count']) {
    counts[key] = 0
    countsCapped[key] = false
  }
  if (!collectionVisibility.follows) hide('users_following')
  if (!collectionVisibility.followers) hide('users_followers')
  if (!collectionVisibility.topicFollows) hide('topics_following')
  if (!collectionVisibility.rssFeedFollows) hide('rss_feeds_following')

  const privateCounts =
    privileged && queryOptions ? await getPrivateCounts(id, queryOptions) : undefined

  return {
    __entity_type: 'user_metrics',
    id,
    counts_are_minimum: Boolean(currentUser),
    count: counts,
    count_capped: countsCapped,
    ...privateCounts,
  }
}

function mapCappedCounts<T>(
  counts: Record<keyof UserMetrics['count'], CappedCount>,
  pick: (count: CappedCount) => T,
): Record<keyof UserMetrics['count'], T> {
  return Object.fromEntries(
    Object.entries(counts).map(([key, value]) => [key, pick(value)]),
  ) as Record<keyof UserMetrics['count'], T>
}

async function getUserMetricsRowByAny(
  idOrUsername: string,
  options: QueryOptions = {},
): Promise<UserMetricsRow | null> {
  const isId = isUUID(idOrUsername)
  const isUsernameValue = isUsername(idOrUsername)

  if (!isId && !isUsernameValue) {
    throw createError(422, `Invalid user identifier: ${idOrUsername}`)
  }

  const { rows } = isId
    ? await read<UserMetricsRow>(
        `/* getUserMetricsRowByAny */
        SELECT id, deleted_at, follows_visibility, followers_visibility, topic_follows_visibility, rss_feed_follows_visibility
        FROM users WHERE id = $1 LIMIT 1`,
        [idOrUsername],
        options,
      )
    : await read<UserMetricsRow>(
        `/* getUserMetricsRowByAny */
        SELECT id, deleted_at, follows_visibility, followers_visibility, topic_follows_visibility, rss_feed_follows_visibility
        FROM users WHERE LOWER(username) = LOWER($1) AND deleted_at IS NULL LIMIT 1`,
        [idOrUsername],
        options,
      )
  return rows[0] ?? null
}

function wrapRefresh(
  fn: (...keys: unknown[]) => Promise<void>,
): (...keys: unknown[]) => Promise<void> {
  return async (...keys: unknown[]): Promise<void> => {
    try {
      return await fn(...keys)
    } catch (err) {
      onError(err as Error)
      throw err
    }
  }
}
