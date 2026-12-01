// Inbound sources whose pointers beforeRetireMonthlyPartition clears or deletes before DETACH, plus
// the crawls/crawl_chunks pair itself. They are locked first so FK teardown cannot invert the lock
// order against a writer. Outbound lookups (urls, hostname_crawler_configurations) are left out:
// ACCESS EXCLUSIVE on shared lookup tables for a whole sweep is not justified by this slice.
export const CRAWL_RETIREMENT_REFERENCES = {
  crawls: [
    'bedrock_embedding_batches',
    'crawl_chunks',
    'user_referral_program_links',
    'user_rss_feed_import_row_discoveries',
  ],
  crawl_chunks: ['bedrock_embedding_batch_entities', 'crawls'],
} as const satisfies Record<string, readonly string[]>
