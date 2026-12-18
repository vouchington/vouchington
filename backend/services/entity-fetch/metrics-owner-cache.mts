import { withPrimaryReads } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser, UserMetrics } from '@services/users/types'
import { getUserProfileMetricsByAny } from './metrics.mts'
import {
  getRecentlyViewedPrivateCounts,
  withRecentlyViewedCounts,
} from './metrics-private-counts.mts'

/**
 * The owner's own profile metrics, cached per owner. Only a non-admin owner reads or fills this
 * entry: an admin sees counts the owner does not, so admins always compute live.
 *
 * Fills read the primary, so a fill right after a write's eviction never pins a replica's older
 * count for the whole TTL. The recently-viewed counts change on every page view, so they are read
 * from Valkey on each request and replace the cached ones.
 *
 * Writers evict this entry through `invalidate.user_metrics`, `invalidate.usersWithMetrics`,
 * `invalidate.owner_user_metrics` and the publication invalidators. A change to someone else's
 * root post that the owner commented on reaches the owner's comment count only when the TTL ends.
 */
export async function getOwnerProfileMetricsCached(
  owner: PrivateUser,
): Promise<UserMetrics | null> {
  if (isAdminUser(owner)) throw new Error('Admins read their profile metrics live')
  const readOwnerMetrics = caches.user_metrics_owner.cacheGetByAny((ownerId: string) =>
    withPrimaryReads(() => getUserProfileMetricsByAny(ownerId, { currentUser: owner })),
  )
  const [metrics, viewed] = await Promise.all([
    readOwnerMetrics(owner.id) as Promise<UserMetrics | null>,
    getRecentlyViewedPrivateCounts(owner.id),
  ])
  if (!metrics?.private_count || !metrics.private_count_capped) return metrics
  return {
    ...metrics,
    ...withRecentlyViewedCounts(
      {
        private_count: metrics.private_count,
        private_count_capped: metrics.private_count_capped,
      },
      viewed,
    ),
  }
}
