'use client'

/**
 * Combined omnisearch endpoint — single request, server fans out across the
 * entity types and returns a lightweight merged response.
 *
 * This is the data path for the command-search dialog's "all", "people", "sources" and "lists" tabs.
 */

import { clientApi } from './instance'
import type { Topic } from '@/types/topics'
import type { Post } from '@/types/posts'
import type { Hostname } from '@/types/hostnames'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { Community } from '@/types/api-responses'
import type {
  CommandSearchList,
  CommandSearchPerson,
  CommandSearchPost,
  CommandSearchSource,
  SearchResults,
} from '@/components/command-search-results'
import type { PageInfo } from '@voucha/types/pagination'

// Lightweight per-entity shapes returned by /api/v1/search.
// Only the fields the command-search dialog actually renders are included.

type CombinedSearchTopic = Pick<Topic, 'id' | 'name' | 'slug' | 'topic_type'>

type CombinedSearchPost = Pick<
  Post,
  'id' | 'post_type' | 'declared_language' | 'lingua_rs_detected_language'
> & {
  title: string
  authored_title: string | null
}

type CombinedSearchDomain = Pick<Hostname, 'id' | 'hostname'>

// The heavy RssFeedItem type has nested objects; the combined endpoint flattens them.
type CombinedSearchNewsItem = {
  id: string
  url: string
  title: string
  feed_title: string
}

type CombinedSearchCommunity = Pick<Community, 'id' | 'name' | 'slug'> & {
  /** True when the authenticated user follows/saves/proxy-follows this community. */
  bookmarked: boolean
}

type CombinedSearchResponse = {
  topics: CombinedSearchTopic[]
  posts: CombinedSearchPost[]
  posts_page_info: PageInfo
  news: CombinedSearchNewsItem[]
  domains: CombinedSearchDomain[]
  communities: CombinedSearchCommunity[]
  people: CommandSearchPerson[]
  sources: CommandSearchSource[]
  lists: CommandSearchList[]
}

/**
 * Fetch every search vertical, or only `group`, in one request and return them as a
 * SearchResults-compatible object for the command-search dialog.
 *
 * Bookmarked communities are sorted to the top.
 */
export async function fetchCombinedSearch(
  q: string,
  signal: AbortSignal,
  options: { after?: string; group?: 'people' | 'sources' | 'lists'; limit?: number } = {},
): Promise<SearchResults> {
  const data = await clientApi.get<CombinedSearchResponse>('/api/v1/search', {
    searchParams: { q, ...options },
    signal,
  })

  // Sort bookmarked communities first, preserving server order within each group.
  const communities = data.communities.toSorted(
    (a, b) => (b.bookmarked ? 1 : 0) - (a.bookmarked ? 1 : 0),
  )

  return {
    topics: data.topics as unknown as Topic[],
    posts: data.posts satisfies CommandSearchPost[],
    posts_page_info: data.posts_page_info,
    news: data.news.map(item => ({
      id: item.id,
      url: { url: item.url },
      data: { title: item.title },
      rss_feed: { title: item.feed_title },
    })) as unknown as RssFeedItem[],
    domains: data.domains as unknown as Hostname[],
    communities: communities as unknown as Community[],
    people: data.people,
    sources: data.sources,
    lists: data.lists,
    fediverse: [],
  }
}
