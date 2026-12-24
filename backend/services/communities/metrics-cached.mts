import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import sql from 'sql-template-strings'
import type { CommunityMetrics } from './types.mts'

// Fill from the primary so a lagging replica cannot repopulate an evicted entry.
/** The page metrics entries of many communities, in order, read in one batch. */
export const getCommunityMetricsCachedBatch =
  caches.community_metrics.cacheGetByAnyBatch<CommunityMetrics>(async ids => {
    const { rows } = await write<CommunityMetrics>(sql`/* getCommunityMetricsCached */
    SELECT *
    FROM view_community_metrics
    WHERE id = ANY(${ids}::uuid[])
  `)
    const byId = new Map(rows.map(row => [row.id, row]))
    return ids.map(id => byId.get(id) ?? null)
  })

/**
 * Community page metrics, shared by every viewer and evicted by each write that changes a count.
 * The view holds no viewer-dependent field.
 */
export async function getCommunityMetricsCached(
  communityId: string,
): Promise<CommunityMetrics | null> {
  const [metrics] = await getCommunityMetricsCachedBatch([communityId])
  return metrics ?? null
}
