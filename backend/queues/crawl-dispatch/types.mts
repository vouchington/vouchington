export type CrawlHostnamesJobs =
  | 'crawl_hostnames_dispatcher'
  | 'crawl_urls_per_hostname_dispatcher'
  | 'crawl_tier1_dispatcher'
  | 'crawl_tier2_dispatcher'
  | 'refresh_hostname_crawler_dispatcher'
  | 'refresh_hostname_crawler'
  | 'crawl_cleanup'

export type CrawlDispatchLane = 'healthy' | 'failing'

/** Fixed sweep bounds and two-lane keyset position prevent retries or newly inserted URLs from starving later work. */
export type CrawlDispatchCursor = {
  sweepStartedAt: string
  lane?: CrawlDispatchLane
  afterTimestamp?: string | null
  afterId?: string
}

/** Two-lane relation-walk cursor for Tier 1 and Tier 2 URL sweeps (keyed by lane and url_id only). */
export type TierCrawlDispatchCursor = {
  sweepStartedAt: string
  lane?: CrawlDispatchLane
  afterId?: string
}

/** Each bounded pass retains the position within its threshold and index range. */
export type CrawlHostnameDispatchCursor = {
  sweepStartedAt: string
  rangeLimit: number
  afterBucketDays: number
  bucketDays?: number
  afterId?: string
}
/** Keyset position for a per-hostname healthy refresh walk when non-due tier rows fill a page. */
export type HostnameCrawlerRefreshUrlCursor = {
  afterTimestamp: string | null
  afterId: string
  selectedUrlIds: string[]
}

export type BoilerplateRemovalJobs = 'boilerplate_removal_dispatcher' | 'boilerplate_removal'
