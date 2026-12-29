import type { Topic } from '@/types/topics'
import type { Post } from '@/types/posts'
import type { Hostname } from '@/types/hostnames'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { ViewRssFeed } from '@/types/rss-feeds'
import type { Community } from '@/types/api-responses'
import type { FediverseSearchResult } from '@/types/fediverse-search'
import type { PageInfo } from '@voucha/types/pagination'

type FullPostSearchResult = Pick<
  Post,
  'id' | 'post_type' | 'title' | 'markdown' | 'declared_language' | 'lingua_rs_detected_language'
>

/** The combined endpoint keeps authored text distinct from its UI display fallback. */
type CombinedPostSearchResult = Pick<
  Post,
  'id' | 'post_type' | 'declared_language' | 'lingua_rs_detected_language'
> & {
  title: string
  authored_title: string | null
}

export type CommandSearchPost = FullPostSearchResult | CombinedPostSearchResult

export type CommandSearchPerson = { id: string; username: string }

export type CommandSearchSource = Pick<ViewRssFeed, 'id' | 'title' | 'feed_type'> & {
  rss_feed_url: { url: string }
  home_page_url: { url: string } | null
  topic: Pick<Topic, 'id' | 'name' | 'slug' | 'topic_type'>
}

export type CommandSearchList = { id: string; name: string }

export type SearchResults = {
  topics: Topic[]
  posts: CommandSearchPost[]
  posts_page_info?: PageInfo
  /** Identifies the query and tab that produced this result for safe continuation. */
  searchKey?: string
  /** The search itself failed, so an empty result does not mean that nothing matched. */
  failed?: boolean
  errorMessage?: string
  news: (Pick<RssFeedItem, 'id' | 'lingua_rs_detected_language'> & {
    url: Pick<RssFeedItem['url'], 'url'>
    data: Pick<RssFeedItem['data'], 'title'>
    rss_feed: Pick<RssFeedItem['rss_feed'], 'title'>
  })[]
  domains: Hostname[]
  communities: Community[]
  people: CommandSearchPerson[]
  sources: CommandSearchSource[]
  lists: CommandSearchList[]
  fediverse: FediverseSearchResult[]
}
