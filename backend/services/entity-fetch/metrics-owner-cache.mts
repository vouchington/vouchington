import { withPrimaryReads } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import { isAdminUser } from '@services/users/authorization'
import type { PrivateUser, UserMetrics } from '@services/users/types'
import { getUserMetricsByAnyCached } from './metrics.mts'
import {
  getPrivateCounts,
  type PrivateCounts,
  getRecentlyViewedPrivateCounts,
  withRecentlyViewedCounts,
} from './metrics-private-counts.mts'

/** Only private totals use the owner cache. Recently viewed counts change on every view. */
export async function getOwnerProfileMetricsCached(
  owner: PrivateUser,
): Promise<UserMetrics | null> {
  if (isAdminUser(owner)) throw new Error('Admins read their profile metrics live')
  const [metrics, privateCounts] = await Promise.all([
    withPrimaryReads(() => getUserMetricsByAnyCached(owner.id, owner)),
    getOwnerPrivateCounts(owner.id),
  ])
  return metrics && { ...metrics, ...privateCounts }
}

const readOwnerPrivateCounts = caches.user_metrics_owner.cacheGetByAny((id: string) =>
  withPrimaryReads(() => getPrivateCounts(id, {})),
)

async function getOwnerPrivateCounts(id: string): Promise<PrivateCounts> {
  const [counts, viewed] = await Promise.all([
    readOwnerPrivateCounts(id) as Promise<PrivateCounts>,
    getRecentlyViewedPrivateCounts(id),
  ])
  return withRecentlyViewedCounts(counts, viewed)
}
