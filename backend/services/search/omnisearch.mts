import { clampLimit, getPaginationLimits } from '@services/pagination'
import { getTopicIds } from '@services/topics/search/get-ids'
import {
  searchUrlHostnames,
  currentUserCanFilterHostnameModeration,
} from '@services/urls-hostnames'
import { searchCommunities } from '@services/communities'
import {
  getTopicIdsCached,
  searchUrlHostnamesCached,
  searchCommunitiesCached,
} from '@services/entity-fetch/search-caches'
import { searchRssFeedsCached } from '@services/entity-fetch/rss-feeds'
import { searchRssFeeds } from '@services/rss-feeds/search'
import { searchDiscoverableUsers } from '@services/users/search-discoverable'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { searchNewsVertical, searchPostsVertical } from './omnisearch-content-verticals.mts'
import type {
  OmnisearchPost,
  OmnisearchNewsItem,
  OmnisearchOptions,
  OmnisearchSource,
} from './omnisearch-types.mts'
export { OMNISEARCH_GROUPS } from './omnisearch-types.mts'
export type { OmnisearchPost, OmnisearchNewsItem, OmnisearchOptions } from './omnisearch-types.mts'

export type OmnisearchTopic = {
  id: string
  name: string
  slug: string
  topic_type: string
}

export type OmnisearchDomain = {
  id: string
  hostname: string
}

export type OmnisearchCommunity = {
  id: string
  name: string
  slug: string
  bookmarked: boolean
}

export type OmnisearchPerson = {
  id: string
  username: string
}

export type OmnisearchResult = {
  topics: OmnisearchTopic[]
  posts: OmnisearchPost[]
  posts_page_info: Awaited<ReturnType<typeof searchPostsVertical>>['page_info']
  news: OmnisearchNewsItem[]
  domains: OmnisearchDomain[]
  communities: OmnisearchCommunity[]
  people: OmnisearchPerson[]
  sources: OmnisearchSource[]
}

function hasPositiveBookmark(p: Record<string, boolean> | undefined): boolean {
  return Boolean(p?.['follow'] || p?.['save'] || p?.['proxy_follow'])
}

async function searchTopicsVertical(options: OmnisearchOptions): Promise<OmnisearchTopic[]> {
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
    text_search_query: textSearchQuery,
    hashtag_topic_ids: hashtagTopicIds?.length ? hashtagTopicIds : undefined,
    limit,
  }
  const { results } = currentUser ? await getTopicIds(params) : await getTopicIdsCached(params)
  return results.map(r => ({ id: r.id, name: r.name, slug: r.slug, topic_type: r.topic_type }))
}

async function searchDomainsVertical(options: OmnisearchOptions): Promise<OmnisearchDomain[]> {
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

async function searchCommunitiesVertical(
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

/** People are found by username, and only by a signed-in viewer, like `GET /api/v1/users?q=`. */
async function searchPeopleVertical(options: OmnisearchOptions): Promise<OmnisearchPerson[]> {
  const { currentUser, textSearchQuery, hashtagTopicIds, hashtagAliasIds, limit } = options
  if (!currentUser || !textSearchQuery) return []
  if (options.hasUnknownHashtag || hashtagTopicIds?.length || hashtagAliasIds?.length) return []
  return searchDiscoverableUsers(textSearchQuery.trim().replace(/^@/, ''), {
    limit: limit ?? getPaginationLimits(3).default,
    viewerId: currentUser.id,
  })
}

/** Only sources that `/sources` lists: enabled, discoverable and not of a type the viewer muted. */
async function searchSourcesVertical(options: OmnisearchOptions): Promise<OmnisearchSource[]> {
  const { currentUser, textSearchQuery, hashtagTopicIds, hashtagAliasIds, limit } = options
  if (options.hasUnknownHashtag || hashtagAliasIds?.length) return []
  const params = {
    text_search_query: textSearchQuery,
    hashtag_topic_ids: hashtagTopicIds,
    is_enabled: true,
    discoverable: true,
    limit: limit ?? getPaginationLimits(3).default,
  }
  const feeds = currentUser
    ? await searchRssFeeds({ ...params, current_user_id: currentUser.id })
    : await searchRssFeedsCached(params)
  return feeds.map(({ id, title, feed_type, rss_feed_url, home_page_url, topic }) => ({
    id,
    title,
    feed_type,
    rss_feed_url: { url: rss_feed_url.url },
    home_page_url: home_page_url && { url: home_page_url.url },
    topic: { id: topic.id, name: topic.name, slug: topic.slug, topic_type: topic.topic_type },
  }))
}

const EMPTY_POSTS: Awaited<ReturnType<typeof searchPostsVertical>> = {
  results: [],
  page_info: { start_cursor: null, end_cursor: null, has_next_page: false },
}

/**
 * Fan out across the search verticals in parallel and return a lightweight
 * merged payload.  Individual vertical failures degrade to an empty array for
 * that vertical rather than failing the whole request.
 */
export async function searchOmnisearch(input: OmnisearchOptions): Promise<OmnisearchResult> {
  const options = { ...input, limit: clampLimit(input.limit, 3) }
  const { group } = options

  const [topicsR, postsR, newsR, domainsR, communitiesR, peopleR, sourcesR] =
    await Promise.allSettled([
      group ? [] : searchTopicsVertical(options),
      group ? EMPTY_POSTS : searchPostsVertical(options),
      group ? [] : searchNewsVertical(options),
      group ? [] : searchDomainsVertical(options),
      group ? [] : searchCommunitiesVertical(options),
      group && group !== 'people' ? [] : searchPeopleVertical(options),
      group && group !== 'sources' ? [] : searchSourcesVertical(options),
    ])
  const posts = postsR.status === 'fulfilled' ? postsR.value : EMPTY_POSTS
  const sources = sourcesR.status === 'fulfilled' ? sourcesR.value : []
  const sourceTopicIds = new Set(sources.map(source => source.topic.id))
  const topics = topicsR.status === 'fulfilled' ? topicsR.value : []

  return {
    // A source and its topic share a page, so the source stands for both.
    topics: topics.filter(topic => !sourceTopicIds.has(topic.id)),
    posts: posts.results,
    posts_page_info: posts.page_info,
    news: newsR.status === 'fulfilled' ? newsR.value : [],
    domains: domainsR.status === 'fulfilled' ? domainsR.value : [],
    communities: communitiesR.status === 'fulfilled' ? communitiesR.value : [],
    people: peopleR.status === 'fulfilled' ? peopleR.value : [],
    sources,
  }
}
