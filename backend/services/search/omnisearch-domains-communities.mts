import { searchCommunitiesCached } from '@services/entity-fetch/community-search-cache'
import { searchUrlHostnamesCached } from '@services/entity-fetch/search-url-hostnames'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { searchCommunities } from '@services/communities'
import { getPaginationLimits } from '@services/pagination'
import {
  currentUserCanFilterHostnameModeration,
  searchUrlHostnames,
} from '@services/urls-hostnames'
import type {
  OmnisearchCommunity,
  OmnisearchDomain,
  OmnisearchOptions,
} from './omnisearch-types.mts'

function hasPositiveBookmark(p: Record<string, boolean> | undefined): boolean {
  return Boolean(p?.['follow'] || p?.['save'] || p?.['proxy_follow'])
}

export async function searchDomainsVertical(
  options: OmnisearchOptions,
): Promise<OmnisearchDomain[]> {
  const {
    currentUser,
    textSearchQuery,
    hashtagTopicIds,
    hashtagAliasIds,
    hasUnknownHashtag,
    limit = getPaginationLimits(3).default,
  } = options
  if (hasUnknownHashtag || hashtagAliasIds?.length || hashtagTopicIds?.length) return []
  if (!textSearchQuery) return []
  const blocked = currentUserCanFilterHostnameModeration(currentUser) ? undefined : (false as const)
  const params = {
    query: textSearchQuery,
    limit,
    is_blocked: blocked,
    includePrivate: currentUserCanFilterHostnameModeration(currentUser),
  }
  const { results } = currentUser
    ? await searchUrlHostnames(params)
    : await searchUrlHostnamesCached(params)
  return results.map(h => ({ id: h.id, hostname: h.hostname }))
}

export async function searchCommunitiesVertical(
  options: OmnisearchOptions,
): Promise<OmnisearchCommunity[]> {
  const {
    currentUser,
    textSearchQuery,
    hashtagTopicIds,
    hashtagAliasIds,
    hasUnknownHashtag,
    limit = getPaginationLimits(3).default,
  } = options
  if (hasUnknownHashtag || hashtagAliasIds?.length) return []
  const params = {
    search: textSearchQuery,
    topicIds: hashtagTopicIds?.length ? hashtagTopicIds : undefined,
    limit,
  }
  const { results } = currentUser
    ? await searchCommunities({ currentUser, ...params })
    : await searchCommunitiesCached(params)
  if (results.length === 0) return []
  const communityIds = results.map(c => c.id)
  const bookmarksMap = currentUser
    ? await getBookmarksForEntities(currentUser, 'community', communityIds)
    : {}
  return results.map(c => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    bookmarked: hasPositiveBookmark(
      (bookmarksMap as Record<string, Record<string, boolean>>)[c.id],
    ),
  }))
}
