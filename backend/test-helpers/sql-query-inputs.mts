import sql, { type SQLStatement } from 'sql-template-strings'

export function createTestSqlStatement(): SQLStatement {
  return sql`SELECT 1 WHERE true`
}

export function createUniversalTopicFiltersBaseQueryForTest(): SQLStatement {
  return sql`SELECT 1 FROM posts p WHERE TRUE`
}

export function createRssFeedItemHashtagFiltersBaseQueryForTest(): SQLStatement {
  return sql`SELECT 1 FROM rss_feed_items WHERE TRUE`
}

export function createEligibleRssFeedItemsCteBaseQueryForTest(): SQLStatement {
  return sql`WITH excluded_rss_feeds AS (SELECT NULL::uuid AS rss_feed_id WHERE FALSE),
    excluded_topics AS (SELECT NULL::uuid AS topic_id WHERE FALSE),
    excluded_hostname_ids AS (SELECT NULL::uuid AS hostname_id WHERE FALSE),
    hidden_items AS (SELECT NULL::uuid AS rss_feed_item_id WHERE FALSE)`
}

export function createCrawlChunksBaseQueryForTest(): SQLStatement {
  return sql`SELECT * FROM crawl_chunks`
}

export function createCrawlChunksMarkdownConditionForTest(): SQLStatement {
  return sql` AND crawl_chunks.markdown IS NOT NULL`
}

export function createCrawlChunksCreatedAtOrderForTest(): SQLStatement {
  return sql` ORDER BY crawl_chunks.created_at DESC`
}

export function createBoundedCursorSeriesInputForTest(count = 4): SQLStatement {
  return sql`/* boundedCursorObject */ SELECT generate_series(1, ${count}) AS id ORDER BY id`
}

export function createReadHnswSettingsProbeForTest(): SQLStatement {
  return sql`/* readHnswSettingsProbe */
    SELECT current_setting('plan_cache_mode', true) AS plan_cache_mode,
           current_setting('hnsw.iterative_scan', true) AS iterative_scan,
           current_setting('hnsw.ef_search', true) AS ef_search,
           current_setting('hnsw.max_scan_tuples', true) AS max_scan_tuples`
}

export function createFailingStatementForTest(): SQLStatement {
  return sql`/* failingStatementProbe */ SELECT 1 / 0 AS value`
}

export function createPlanSettingsProbeForTest(): SQLStatement {
  return sql`/* planSettingsProbe */
    SELECT current_setting('plan_cache_mode') AS plan_cache_mode, current_setting('jit') AS jit`
}
