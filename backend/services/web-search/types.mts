import type { ViewUrl } from '@services/urls/types'
import type { PublicUser } from '@services/users/types'
import type { PageInfo } from '@voucha/types/pagination'

export const WEB_SEARCH_SCOPES = ['web', 'community', 'following'] as const
export type WebSearchScope = (typeof WEB_SEARCH_SCOPES)[number]

export const LINK_SIGNALS = ['vouched', 'posted', 'upvoted', 'shared', 'listed'] as const
export type LinkSignal = (typeof LINK_SIGNALS)[number]

export const WEB_SEARCH_SORTS = ['relevance', 'trusted', 'recent', 'most_vouched'] as const
export type WebSearchSort = (typeof WEB_SEARCH_SORTS)[number]

export function validWebSearchSort(scope: WebSearchScope, sort: WebSearchSort | undefined) {
  return (
    sort === undefined ||
    (scope === 'web'
      ? sort === 'trusted' || sort === 'relevance'
      : sort === 'recent' || sort === 'most_vouched')
  )
}

export type WebSearchOptions = {
  sort?: WebSearchSort
  /** May hold one `site:example.com` term. */
  query: string
  limit?: number
  /** Opaque `page_info.end_cursor` from the previous page of the same query. */
  after?: string
}

export type WebSearchResult = {
  url: ViewUrl
  snippet: string | null
  match_type: 'content' | 'url'
}

export type WebSearchResponse = {
  results: WebSearchResult[]
  page_info: PageInfo
}

/** People who vouched for the page, and the URL the viewer's own vouch is on. */
export type UrlVouchSummary = {
  count: number
  /** More people may have vouched than `count` says: counting stopped at the cap. */
  count_capped: boolean
  /** Pass it to remove the vouch. */
  viewer_vouch_url_id: string | null
}

export type LinkEndorsement = {
  signal: LinkSignal
  /** Followed people only, five at most; empty outside the following scope. */
  users: (PublicUser & { vouch_note?: { id: string; text: string } })[]
}

/** One result in any scope. */
export type LinkSearchResult = {
  url: ViewUrl
  title: string | null
  description: string | null
  /** Set for text matches in the web scope. */
  snippet: string | null
  /** Null outside the web scope. */
  match_type: 'content' | 'url' | null
  vouches: UrlVouchSummary
  /** Why the link is listed; empty in the web scope. */
  endorsements: LinkEndorsement[]
}

export type LinkSearchResponse = {
  results: LinkSearchResult[]
  page_info: PageInfo
}
