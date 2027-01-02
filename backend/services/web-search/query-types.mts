export type WebSearchQueryParams = {
  trusted: boolean
  trust: number | null
  query: string
  /** Null lists every URL of the site. */
  likeQuery: string | null
  /** `reversed_hostname` of the site filter; null searches every site. */
  reversedSite: string | null
  recentCrawlCutoffId: string
  /** Matching chunks ranked before the best chunk per URL is chosen. */
  chunkCap: number
  /** Page size plus the has-more probe row. */
  fetchLimit: number
  /** Resume after this content row; null starts at the first content row. */
  contentScore: number | null
  contentId: string | null
  /** In relevance order, a URL-tier cursor skips content, which precedes every URL-only match. */
  skipContent: boolean
  urlCursorId: string | null
}

export type CommunityLinksQueryParams = {
  /** `following` names who endorsed each link; `community` counts everyone and names nobody. */
  scope: 'community' | 'following'
  random?: { previous: string | null }
  mostVouched: boolean
  cursorCount: number | null
  text: string
  likeQuery: string
  /** `reversed_hostname` of the site filter. */
  reversedSite: string | null
  /** Oldest activity read, as a date and as the UUIDv7 lower bound for the same moment. */
  cutoff: Date
  cutoffId: string
  fetchLimit: number
  /** Resume after this link: `cursorCount` first when `mostVouched`, then microseconds of its newest activity, then its URL id. */
  cursorActivity: string | null
  cursorId: string | null
}
