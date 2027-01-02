import { currentUserCanViewShares } from '@services/users/visible-sharer'
import { read, withPrimaryReads } from '@data-stores/psql'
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
  collectionVisibility,
  getMetricsCollectionVisibility,
  type CollectionSettings,
} from './metrics-collection-visibility.mts'
import { caches } from '@services/entity-cache/caches'
import { getUserCacheKeys } from '@services/entity-cache/keys'
import onError from '@modules/on-error'

type UserMetricsRow = CollectionSettings & {
  id: string
  deleted_at: Date | null
  shares_public: boolean
  suspended: boolean
}

const ALL_LISTS_VISIBLE: Omit<UserMetrics['lists_visible'], 'shares'> = {
  vouched_links: true,
  users_following: true,
  users_followers: true,
  topics_following: true,
  rss_feeds_following: true,
  communities_member: true,
}

const AUDIENCE_GATED_COUNTS = [
  'users_following',
  'users_followers',
  'topics_following',
  'rss_feeds_following',
] as const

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
    anonymousVisibility: await collectionVisibility(null, row.id, row),
    sharesPublic: row.shares_public,
    suspended: row.suspended,
  }
}

// See docs/overview/architecture/reference-tier-3-backend-valkey-cache.md for the two cache shapes.
// Filled from the primary: concurrent misses share one load, so the owner, who must see their own
// writes, can receive the load another viewer started.
const fillSharedMetrics = (idOrUsername: string) =>
  withPrimaryReads(() => getSharedMetrics(idOrUsername))
const readSharedMetrics = caches.user_metrics.cacheGetByAny(fillSharedMetrics)

export async function getUserMetricsByAnyCached(
  id: string,
  currentUser?: PrivateUser,
): Promise<UserMetrics | null> {
  const [shared, visibility, shares] = await Promise.all([
    readSharedMetrics(id),
    currentUser && !currentUserCanAccessUser(currentUser, id)
      ? getMetricsCollectionVisibility(currentUser, id)
      : undefined,
    currentUser && currentUser.id !== id && isUUID(id)
      ? currentUserCanViewShares(currentUser, id)
      : undefined,
  ])
  if (!shared) return null
  return buildUserMetrics(shared, currentUser, visibility, shares)
}

// Split from @services/entity-cache/refresh.mts's `refresh.user_metrics`: entity-cache must not
// import @services/users/metrics (that direction would create a users<->entity-cache cycle since
// entity-cache already depends on users for get.mts's getPrivateUserByAny/getPublicUserByAny).
export const refreshUserMetricsCache = wrapRefresh(async (...keys: unknown[]): Promise<void> => {
  const cacheKeys = await getUserCacheKeys(...keys)
  if (cacheKeys.length > 0) {
    // Only an owner's request fills the private cache.
    await Promise.all([
      caches.user_metrics.refreshById(cacheKeys, fillSharedMetrics),
      caches.user_metrics_owner.invalidateCacheGetByAny(...cacheKeys),
    ])
  }
})

async function buildUserMetrics(
  shared: NonNullable<Awaited<ReturnType<typeof getSharedMetrics>>>,
  currentUser: PrivateUser | undefined,
  visibility: Awaited<ReturnType<typeof getMetricsCollectionVisibility>> | undefined,
  shares: boolean | undefined,
): Promise<UserMetrics> {
  const { id } = shared
  const privileged = currentUserCanAccessUser(currentUser ?? null, id)
  const listsVisible = privileged ? ALL_LISTS_VISIBLE : (visibility ?? shared.anonymousVisibility)
  // Mask copies so a restricted response never mutates another audience's cache entry.
  const counts = { ...shared.count }
  const countsCapped = { ...shared.count_capped }
  // The membership total is not masked: it only ever counts memberships shown to everyone.
  for (const key of AUDIENCE_GATED_COUNTS) {
    if (listsVisible[key]) continue
    counts[key] = 0
    countsCapped[key] = false
  }

  const privateCounts = isAdminUser(currentUser ?? null)
    ? await getPrivateCounts(id, {})
    : undefined

  return {
    __entity_type: 'user_metrics',
    id,
    counts_are_minimum: Boolean(currentUser),
    count: counts,
    count_capped: countsCapped,
    lists_visible: {
      ...listsVisible,
      vouched_links: listsVisible.vouched_links && !shared.suspended,
      shares: !currentUser
        ? shared.sharesPublic && !shared.suspended
        : currentUser.id === id
          ? !shared.suspended
          : (shares ?? (await currentUserCanViewShares(currentUser, id))),
    },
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

  const where = isId ? 'id = $1' : 'LOWER(username) = LOWER($1) AND deleted_at IS NULL'
  const { rows } = await read<UserMetricsRow>(
    `/* getUserMetricsRowByAny */
    SELECT id, deleted_at, likes_visibility, follows_visibility, followers_visibility, topic_follows_visibility,
      rss_feed_follows_visibility, community_memberships_visibility, shares_visibility = 'everyone' AS shares_public,
      EXISTS (SELECT 1 FROM user_suspensions WHERE user_id = users.id AND lifted_at IS NULL) AS suspended
    FROM users WHERE ${where} LIMIT 1`,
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
