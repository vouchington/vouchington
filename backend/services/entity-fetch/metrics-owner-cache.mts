import { countRecentlyViewed } from '@services/recently-viewed'
import { withPrimaryReads } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser, UserMetrics } from '@services/users/types'
import { getUserMetricsByAnyCached } from './metrics.mts'
import {
  getPrivateRelationCounts,
  type PrivateCounts,
  withRecentlyViewedCounts,
} from './metrics-private-counts.mts'

/** Only private totals use the owner cache. Recently viewed counts change on every view. */
export async function getOwnerProfileMetricsCached(
  owner: PrivateUser,
): Promise<UserMetrics | null> {
  if (isAdminUser(owner)) throw new Error('Admins read their profile metrics live')
  const [metrics, privateCounts] = await Promise.all([
    getUserMetricsByAnyCached(owner.id, owner),
    getOwnerPrivateCounts(owner.id),
  ])
  return metrics && { ...metrics, ...privateCounts }
}

const readOwnerPrivateCounts = caches.user_metrics_owner.cacheGetByAny((id: string) =>
  withPrimaryReads(() => getPrivateRelationCounts(id, {})),
)

async function getOwnerPrivateCounts(id: string): Promise<PrivateCounts> {
  const [counts, viewed] = await Promise.all([readOwnerPrivateCounts(id), countRecentlyViewed(id)])
  if (!counts) throw new Error('Missing owner relation counts')
  return withRecentlyViewedCounts(counts, viewed)
}
