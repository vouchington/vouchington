import { getCommunityByAnyCachedBatch } from '@services/communities/get-cached'
import { searchCommunities } from '@services/communities/search'
import { toSearchCommunity } from '@services/communities/search/result-mapper'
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
    const { results, page_info, community_metrics } = await searchCommunities(options)
    return { ids: results.map(community => community.id), page_info, community_metrics }
  },
)

/**
 * Signed-out community search: cached ids and search counts, with current rows and owners read by ID.
 * A community made private or deleted since the search was cached drops out. The counts stay the
 * search's own, so they match what the signed-in and MCP searches show and order by.
 */
export async function searchCommunitiesCached(
  options: AnonymousCommunitySearchOptions,
): Promise<SearchCommunitiesResult> {
  const { ids, page_info, community_metrics } = await searchCommunityIdsCached(options)
  const communities = await getCommunityByAnyCachedBatch(ids)
  const found = communities.flatMap(community =>
    community?.visibility === 'public' ? [community] : [],
  )
  return {
    results: found.map(toSearchCommunity),
    users: Object.fromEntries(found.flatMap(({ owner }) => (owner ? [[owner.id, owner]] : []))),
    page_info,
    community_metrics: Object.fromEntries(
      found.flatMap(({ id }) => {
        const counts = community_metrics?.[id]
        return counts ? [[id, counts]] : []
      }),
    ),
  }
}
