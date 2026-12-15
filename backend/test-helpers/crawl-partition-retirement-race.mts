import { timestampToUuidv7LowerBound } from '@vouchington/postgres/partitions'
import type { beginTransaction, QueryExecutor } from '@data-stores/psql'
import { buildCrawlRetirementSchemaSql } from './crawl-partition-retirement-schema.mts'
import { createOperatorPartitionRaceSchema } from './operator-partition-creation-race.mts'

export const RETIRE_YEAR = 2020
export const RETIRE_REFERENCE_DATE = new Date('2020-03-15T00:00:00.000Z')
export const JAN_UPPER_BOUND = new Date('2020-02-01T00:00:00.000Z')

export function monthUuid(month: number, offset: number): string {
  const ms = Date.UTC(RETIRE_YEAR, month - 1, 15) + offset
  const base = timestampToUuidv7LowerBound(ms)
  return `${base.slice(0, 24)}${offset.toString(16).padStart(12, '0')}`
}

export async function createCrawlRetirementRaceFixture() {
  const begin = await createOperatorPartitionRaceSchema(false)
  {
    await using setup = await begin()
    await setup.client.query(buildCrawlRetirementSchemaSql())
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

  async function insertCrawlAndChunk(urlId: string, crawlId: string) {
    await using writer = await begin()
    await writer(
      '/* testCrawlRetirement:siblingCrawl */ INSERT INTO crawls (id, url_id, completed_at, has_pending_embeddings) VALUES ($1, $2, NOW(), false)',
      [crawlId, urlId],
    )
    await writer(
      '/* testCrawlRetirement:siblingChunk */ INSERT INTO crawl_chunks (crawl_id, order_index, gemini_embedding_2_embedding_created_at) VALUES ($1, 0, NOW())',
      [crawlId],
    )
    await writer.commit()
  }

  async function seedBulkReferralCrawls(urlId: string, crawlIds: readonly string[]) {
    await using tx = await begin()
    await tx('/* testCrawlRetirement:seedUrl */ INSERT INTO urls (id) VALUES ($1)', [urlId])
    await tx(
      '/* testCrawlRetirement:seedCrawls */ INSERT INTO crawls (id, url_id, completed_at, has_pending_embeddings) SELECT id, $2, NOW(), false FROM unnest($1::uuid[]) AS id',
      [crawlIds, urlId],
    )
    await tx(
      '/* testCrawlRetirement:seedLinks */ INSERT INTO user_referral_program_links (id, last_crawl_id) SELECT id, id FROM unnest($1::uuid[]) AS id',
      [crawlIds],
    )
    await tx.commit()
  }

  async function seedReferralAndRss(opts: {
    urlId: string
    crawlIds: readonly string[]
    linkId: string
    feedId: string
    rssCrawlId: string
  }) {
    await using tx = await begin()
    await tx('/* testCrawlRetirement:seedUrl */ INSERT INTO urls (id) VALUES ($1)', [opts.urlId])
    await tx(
      '/* testCrawlRetirement:seedCrawls */ INSERT INTO crawls (id, url_id, completed_at, has_pending_embeddings) SELECT id, $2, NOW(), false FROM unnest($1::uuid[]) AS id',
      [opts.crawlIds, opts.urlId],
    )
    await tx(
      '/* testCrawlRetirement:seedLink */ INSERT INTO user_referral_program_links (id, last_crawl_id) VALUES ($1, $2)',
      [opts.linkId, opts.crawlIds[0]!],
    )
    await tx('/* testCrawlRetirement:seedFeed */ INSERT INTO rss_feeds (id) VALUES ($1)', [
      opts.feedId,
    ])
    await tx(
      '/* testCrawlRetirement:seedFeedCrawl */ INSERT INTO rss_feed_crawls (id, rss_feed_id) VALUES ($1, $2)',
      [opts.rssCrawlId, opts.feedId],
    )
    await tx.commit()
  }

  return {
    begin: begin as unknown as typeof beginTransaction,
    unlockedQuery,
    tableExists,
    seedCrawlGraph,
    insertCrawlAndChunk,
    seedBulkReferralCrawls,
    seedReferralAndRss,
    markCrawlPending: (crawlId: string) =>
      unlockedQuery(
        '/* testCrawlRetirement:markPending */ UPDATE crawls SET has_pending_embeddings = true WHERE id = $1',
        [crawlId],
      ),
    markChunkEmbedded: (crawlId: string) =>
      unlockedQuery(
        '/* testCrawlRetirement:embedChunk */ UPDATE crawl_chunks SET gemini_embedding_2_embedding_created_at = NOW() WHERE crawl_id = $1',
        [crawlId],
      ),
    advanceReferralLink: (linkId: string, crawlId: string) =>
      unlockedQuery(
        '/* testCrawlRetirement:advanceLink */ UPDATE user_referral_program_links SET last_crawl_id = $2 WHERE id = $1',
        [linkId, crawlId],
      ),
    readChunkIds: async (crawlId: string) =>
      (
        await unlockedQuery<{ crawl_id: string }>(
          '/* testCrawlRetirement:readSibling */ SELECT crawl_id FROM crawl_chunks WHERE crawl_id = $1',
          [crawlId],
        )
      ).rows,
    readReferralLinkCrawlIds: async (linkId: string) =>
      (
        await unlockedQuery<{ last_crawl_id: string | null }>(
          '/* testCrawlRetirement:readLink */ SELECT last_crawl_id FROM user_referral_program_links WHERE id = $1',
          [linkId],
        )
      ).rows,
    holdTableLock: async (target: 'crawls' | 'rss_feed_crawls' | 'rss_feeds', feedId?: string) => {
      const reader = await begin()
      await reader(
        target === 'rss_feeds'
          ? '/* testCrawlRetirement:holdFeed */ SELECT id FROM rss_feeds WHERE id = $1'
          : `/* testCrawlRetirement:hold${target} */ SELECT id FROM ${target} LIMIT 1`,
        target === 'rss_feeds' ? [feedId] : undefined,
      )
      return reader
    },
  }
}
