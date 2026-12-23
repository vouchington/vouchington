export type CrawlEmbedsJobPayloads = {
  backfill_crawl_embeds: { cursor?: CrawlEmbedBackfillCursor }
  resolve_crawl_oembed: ResolveCrawlOembedData
}

/** Retained in the backfill job: the sweep's fence and the last crawl read by the last handled page. */
export type CrawlEmbedBackfillCursor = { sweepStartedAt: string; afterId?: string }

export type ResolveCrawlOembedData = { crawl_id: string }

export type CrawlEmbedEntry = {
  crawlId: string
  endpointHostname: string
}

export type EnqueueCrawlEmbedOptions = {
  /** Hostname of the persisted oEmbed endpoint; used only for queue ordering. */
  endpointHostname: string
  priority?: number
}
