import type { PrivateUser } from '@services/users/types'
import type { ViewRssFeed } from '@voucha/types/entities/rss-feed'

export type OmnisearchPost = {
  id: string
  post_type: string
  title: string
  authored_title: string | null
  declared_language: string | null
  lingua_rs_detected_language: string | null
}

export type OmnisearchNewsItem = {
  id: string
  url: string
  title: string
  feed_title: string
}

export type OmnisearchPerson = {
  id: string
  username: string
}

/** A news source, channel or podcast. Its page is the page of its topic. */
export type OmnisearchSource = {
  id: string
  title: string | null
  feed_type: ViewRssFeed['feed_type']
  rss_feed_url: { url: string }
  home_page_url: { url: string } | null
  topic: { id: string; name: string; slug: string; topic_type: string }
}

export type OmnisearchList = {
  id: string
  name: string
}

/** Groups the search dialog reads on their own, without the other groups. */
export const OMNISEARCH_GROUPS = ['people', 'sources', 'lists'] as const

export type OmnisearchOptions = {
  /** Search only this group; every other group comes back empty. */
  group?: (typeof OMNISEARCH_GROUPS)[number]
  /** Authenticated user; controls which cached vs. live paths are used. */
  currentUser?: PrivateUser | null
  /** Undefined for text search, null for an unknown URL. Only news and posts use this lookup. */
  pastedUrlId?: string | null
  /** Plain-text portion of the query after hashtag mentions are stripped. */
  textSearchQuery?: string
  /** Topic IDs resolved from `#topic-name` mentions for verticals that support topic filtering. */
  hashtagTopicIds?: string[]
  /** Unlinked alias IDs resolved from hashtag mentions for post and news filtering. */
  hashtagAliasIds?: string[]
  /** An unresolved hashtag makes the complete AND-filtered search empty. */
  hasUnknownHashtag?: boolean
  /** Per-vertical result cap. Defaults to 3. */
  limit?: number
  /** Opaque post-search continuation cursor; other verticals remain on their first page. */
  postAfter?: string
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
