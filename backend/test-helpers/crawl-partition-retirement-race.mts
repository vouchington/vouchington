import { timestampToUuidv7LowerBound } from '@vouchington/postgres/partitions'
import type { beginTransaction, QueryExecutor } from '@data-stores/psql'
import { createOperatorPartitionRaceSchema } from './operator-partition-creation-race.mts'

export const RETIRE_YEAR = 2020
export const RETIRE_REFERENCE_DATE = new Date('2020-03-15T00:00:00.000Z')
export const JAN_UPPER_BOUND = new Date('2020-02-01T00:00:00.000Z')

export function monthUuid(month: number, offset: number): string {
  const ms = Date.UTC(RETIRE_YEAR, month - 1, 15) + offset
  const base = timestampToUuidv7LowerBound(ms)
  const tail = offset.toString(16).padStart(12, '0')
  return `${base.slice(0, 24)}${tail}`
}

export async function createCrawlRetirementRaceFixture() {
  const begin = await createOperatorPartitionRaceSchema(false)
  const janFrom = timestampToUuidv7LowerBound(Date.UTC(2020, 0, 1))
  const janTo = timestampToUuidv7LowerBound(Date.UTC(2020, 1, 1))
  const febTo = timestampToUuidv7LowerBound(Date.UTC(2020, 2, 1))
  {
    await using setup = await begin()
    await setup.client.query(`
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
    `)
    await setup.commit()
  }

  const unlockedQuery: QueryExecutor = (async (
    input: string | { text: string },
    values?: unknown[],
  ) => {
    await using tx = await begin()
    const result = await tx(input as string, values)
    await tx.commit()
    return result
  }) as unknown as QueryExecutor

  async function tableExists(name: string): Promise<boolean> {
    const { rows } = await unlockedQuery<{ exists: boolean }>(
      '/* testCrawlRetirement:exists */ SELECT to_regclass($1) IS NOT NULL AS exists',
      [name],
    )
    return rows[0]?.exists ?? false
  }

  async function seedCrawlGraph(options: {
    urlId: string
    crawlId: string
    batchId: string
    linkId: string
    discoveryRowId?: string
    chunkEmbedded: boolean
  }) {
    await using tx = await begin()
    await tx('/* testCrawlRetirement:seedUrl */ INSERT INTO urls (id) VALUES ($1)', [options.urlId])
    await tx(
      '/* testCrawlRetirement:seedCrawl */ INSERT INTO crawls (id, url_id, completed_at, has_pending_embeddings) VALUES ($1, $2, NOW(), false)',
      [options.crawlId, options.urlId],
    )
    await tx(
      '/* testCrawlRetirement:seedChunk */ INSERT INTO crawl_chunks (crawl_id, order_index, gemini_embedding_2_embedding_created_at) VALUES ($1, 0, $2)',
      [options.crawlId, options.chunkEmbedded ? new Date() : null],
    )
    await tx(
      '/* testCrawlRetirement:seedBatch */ INSERT INTO gemini_embedding_batches (id, crawl_id) VALUES ($1, $2)',
      [options.batchId, options.crawlId],
    )
    await tx(
      '/* testCrawlRetirement:seedEntity */ INSERT INTO gemini_embedding_batch_entities (batch_id, crawl_id, crawl_order_index) VALUES ($1, $2, 0)',
      [options.batchId, options.crawlId],
    )
    await tx(
      '/* testCrawlRetirement:seedLink */ INSERT INTO user_referral_program_links (id, last_crawl_id) VALUES ($1, $2)',
      [options.linkId, options.crawlId],
    )
    if (options.discoveryRowId) {
      await tx(
        '/* testCrawlRetirement:seedDiscovery */ INSERT INTO user_rss_feed_import_row_discoveries (import_row_id, discovery_url_id, crawl_id) VALUES ($1, $2, $3)',
        [options.discoveryRowId, options.urlId, options.crawlId],
      )
    }
    await tx.commit()
  }

  return {
    begin: begin as unknown as typeof beginTransaction,
    unlockedQuery,
    tableExists,
    seedCrawlGraph,
  }
}
