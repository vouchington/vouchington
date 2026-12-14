import { timestampToUuidv7LowerBound } from '@vouchington/postgres/partitions'

export function buildCrawlRetirementSchemaSql(): string {
  const janFrom = timestampToUuidv7LowerBound(Date.UTC(2020, 0, 1))
  const janTo = timestampToUuidv7LowerBound(Date.UTC(2020, 1, 1))
  const febTo = timestampToUuidv7LowerBound(Date.UTC(2020, 2, 1))
  return `
    CREATE TABLE urls (id uuid PRIMARY KEY);
    CREATE TABLE crawls (
      id uuid PRIMARY KEY,
      url_id uuid NOT NULL REFERENCES urls ON DELETE CASCADE,
      completed_at timestamptz,
      has_pending_embeddings boolean NOT NULL DEFAULT false
    ) PARTITION BY RANGE (id);
    CREATE TABLE crawls__p_2020_01 PARTITION OF crawls FOR VALUES FROM ('${janFrom}') TO ('${janTo}');
    CREATE TABLE crawls__p_2020_02 PARTITION OF crawls FOR VALUES FROM ('${janTo}') TO ('${febTo}');
    CREATE TABLE crawl_chunks (
      crawl_id uuid NOT NULL REFERENCES crawls(id) ON DELETE CASCADE,
      order_index int NOT NULL,
      PRIMARY KEY (crawl_id, order_index),
      gemini_embedding_2_embedding_created_at timestamptz
    ) PARTITION BY RANGE (crawl_id);
    CREATE TABLE crawl_chunks__p_2020_01 PARTITION OF crawl_chunks FOR VALUES FROM ('${janFrom}') TO ('${janTo}');
    CREATE TABLE crawl_chunks__p_2020_02 PARTITION OF crawl_chunks FOR VALUES FROM ('${janTo}') TO ('${febTo}');
    CREATE TABLE gemini_embedding_batches (id uuid PRIMARY KEY, crawl_id uuid REFERENCES crawls ON DELETE SET NULL);
    CREATE TABLE gemini_embedding_batch_entities (
      batch_id uuid NOT NULL REFERENCES gemini_embedding_batches ON DELETE CASCADE,
      crawl_id uuid,
      crawl_order_index int,
      FOREIGN KEY (crawl_id, crawl_order_index) REFERENCES crawl_chunks(crawl_id, order_index) ON DELETE CASCADE
    );
    CREATE TABLE user_referral_program_links (id uuid PRIMARY KEY, last_crawl_id uuid REFERENCES crawls ON DELETE SET NULL);
    CREATE TABLE user_rss_feed_import_row_discoveries (
      import_row_id uuid NOT NULL,
      discovery_url_id uuid NOT NULL,
      crawl_id uuid REFERENCES crawls ON DELETE SET NULL,
      PRIMARY KEY (import_row_id, discovery_url_id)
    );
    CREATE TABLE rss_feeds (id uuid PRIMARY KEY);
    CREATE TABLE rss_feed_crawls (
      id uuid PRIMARY KEY,
      rss_feed_id uuid NOT NULL REFERENCES rss_feeds ON DELETE CASCADE,
      redirect_url_id uuid REFERENCES urls ON DELETE SET NULL
    ) PARTITION BY RANGE (id);
    CREATE TABLE rss_feed_crawls__p_2020_01 PARTITION OF rss_feed_crawls FOR VALUES FROM ('${janFrom}') TO ('${janTo}');
    CREATE TABLE rss_feed_crawls__p_2020_02 PARTITION OF rss_feed_crawls FOR VALUES FROM ('${janTo}') TO ('${febTo}');
  `
}
