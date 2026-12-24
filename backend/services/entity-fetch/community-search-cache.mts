import { getCommunityByAnyCachedBatch } from '@services/communities/get-cached'
import { getCommunityMetricsCachedBatch } from '@services/communities/metrics-cached'
import { searchCommunities } from '@services/communities/search'
import { toSearchCommunity } from '@services/communities/search/result-mapper'
import type { CommunityMetrics } from '@services/communities/types'
import type { SearchCommunitiesResult } from '@services/communities/search-types'
import { COMMUNITIES_ANON_CACHE } from '@services/entity-cache/anonymous-search-prefixes'
import { createSearchCache } from '@services/entity-cache/search-cache'

type AnonymousCommunitySearchOptions = Omit<
  NonNullable<Parameters<typeof searchCommunities>[0]>,
  'currentUser'
> & { currentUser?: null | undefined }

const searchCommunityIdsCached = createSearchCache(
  COMMUNITIES_ANON_CACHE,
  async (options: AnonymousCommunitySearchOptions) => {
    const { results, page_info } = await searchCommunities(options)
    return { ids: results.map(community => community.id), page_info }
  },
)

/**
 * Signed-out community search: cached ids, current rows, owners and counts read by ID. A community
 * made private or deleted since the search was cached drops out.
 */
export async function searchCommunitiesCached(
  options: AnonymousCommunitySearchOptions,
): Promise<SearchCommunitiesResult> {
  const { ids, page_info } = await searchCommunityIdsCached(options)
  const [communities, metrics] = await Promise.all([
    getCommunityByAnyCachedBatch(ids),
    getCommunityMetricsCachedBatch(ids),
  ])
  const found = communities.flatMap((community, index) =>
    community?.visibility === 'public' ? [{ community, counts: metrics[index] }] : [],
  )
  return {
    results: found.map(({ community }) => toSearchCommunity(community)),
    users: Object.fromEntries(
      found.flatMap(({ community: { owner } }) => (owner ? [[owner.id, owner]] : [])),
    ),
    page_info,
    community_metrics: Object.fromEntries(
      found.flatMap(({ community: { id }, counts }) =>
        counts ? [[id, toSearchMetrics(id, counts)]] : [],
      ),
    ),
  }
}

function toSearchMetrics(id: string, counts: CommunityMetrics): CommunityMetrics {
  return {
    __entity_type: 'community_metrics',
    id,
    member_count: counts.member_count,
    post_count: counts.post_count,
    list_item_count: counts.list_item_count,
    proxy_follow_count: counts.proxy_follow_count,
    proxy_mute_count: counts.proxy_mute_count,
    virtual_subscription_count: counts.virtual_subscription_count,
  }
}
