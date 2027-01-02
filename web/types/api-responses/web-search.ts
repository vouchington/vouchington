import type * as Api from './shared'

type PageInfo = Api.PageInfo

interface WebSearchResultHostname {
  __entity_type: 'hostname'
  id: string
  hostname: string
  topic_id: string | null
}

interface WebSearchResultUrl {
  __entity_type: 'url'
  id: string
  url: string
  pathname: string
  search_params: Record<string, string>
  canonical_url_id: string | null
  hostname: WebSearchResultHostname | null
}

export type WebSearchScope = 'web' | 'community' | 'following'

export interface UrlVouchSummary {
  count: number
  /** More people may have vouched than `count` says. */
  count_capped: boolean
  /** The URL the viewer's own vouch is on; pass it to remove the vouch. */
  viewer_vouch_url_id: string | null
}

export interface LinkEndorsement {
  signal: 'vouched' | 'posted' | 'upvoted' | 'shared' | 'listed'
  /** Followed people, five at most; empty outside the following scope. */
  users: { id: string; username: string | null; vouch_note?: { id: string; text: string } }[]
}

export interface WebSearchResultItem {
  url: WebSearchResultUrl
  title: string | null
  description: string | null
  snippet: string | null
  match_type: 'content' | 'url' | null
  vouches: UrlVouchSummary
  endorsements: LinkEndorsement[]
}

export interface WebSearchResponseBody {
  results: WebSearchResultItem[]
  page_info: PageInfo
}

export interface VouchedLink {
  note: string | null
  note_id: string | null
  id: string
  url: string
  hostname: string
  title: string | null
  description: string | null
  created_at: string
}

export type VouchedLinksPage = Api.ListResponse<VouchedLink>

export interface UrlVouchResponseBody {
  title: string | null
  url_id: string
  vouches: UrlVouchSummary
}
