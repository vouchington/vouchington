import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import {
  classifierSlotLimit,
  getDiscoveryBoost,
  moderatorEvalsConfig,
} from '@services/evals/moderator-evals-config'

/** Publish one indexed ordering for every reader. Settings expire before the connection returns to the pool. */
export async function refreshCommunityDiscovery(sort: 'discovery' | 'trending'): Promise<void> {
  await moderatorEvalsConfig.waitForInitialization()
  await using tx = await beginTransaction()
  await tx(sql`
    /* refreshCommunityDiscovery.settings */
    SELECT set_config('voucha.discovery_boost', ${String(getDiscoveryBoost())}, true),
           set_config('voucha.plus_slots', ${String(classifierSlotLimit('plus'))}, true),
           set_config('voucha.pro_slots', ${String(classifierSlotLimit('pro'))}, true)
  `)
  await tx(
    sort === 'trending'
      ? '/* refreshCommunityDiscovery */ REFRESH MATERIALIZED VIEW CONCURRENTLY mv_trending_communities'
      : '/* refreshCommunityDiscovery */ REFRESH MATERIALIZED VIEW CONCURRENTLY mv_community_search_counts',
  )
  await tx.commit()
}
