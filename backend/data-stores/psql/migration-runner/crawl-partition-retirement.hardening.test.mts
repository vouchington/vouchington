import { describe, expect, it, vi } from 'vitest'
import type { QueryExecutor } from '../types.mts'
import {
  createCrawlRetirementRaceFixture,
  JAN_UPPER_BOUND,
  monthUuid,
  RETIRE_REFERENCE_DATE,
} from '../../../test-helpers/crawl-partition-retirement-race.mts'
import { beforePartitionStatement } from '../../../test-helpers/operator-partition-creation-race.mts'
import { sentryCaptureExceptionMock } from '../../../test-helpers/vitest.setup.sentry-mock.mts'
import { retireMonthlyPartitionCandidate } from './monthly-partitions.mts'

const crawlsCandidate = {
  table: 'crawls',
  partition: 'crawls__p_2020_01',
  upperBound: JAN_UPPER_BOUND,
}

const chunksCandidate = {
  table: 'crawl_chunks',
  partition: 'crawl_chunks__p_2020_01',
  upperBound: JAN_UPPER_BOUND,
}

const rssCandidate = {
  table: 'rss_feed_crawls',
  partition: 'rss_feed_crawls__p_2020_01',
  upperBound: JAN_UPPER_BOUND,
}

describe('crawl partition retirement hardening', () => {
  it('allows sibling-month writes during bounded reference drain and drops both partitions', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const urlId = monthUuid(1, 1)
    const crawlId = monthUuid(1, 2)
    const siblingCrawlId = monthUuid(2, 1)
    const batchId = monthUuid(1, 3)
    const linkId = monthUuid(1, 4)
    const discoveryRowId = monthUuid(1, 5)
    await fixture.seedCrawlGraph({
      urlId,
      crawlId,
      batchId,
      linkId,
      discoveryRowId,
      chunkEmbedded: true,
    })

    const chunkDrainQuery = beforePartitionStatement(
      fixture.unlockedQuery,
      'drainMonthlyPartitionReferences:deleteChunkBatchEntities',
      async () => {
        await using writer = await fixture.begin()
        await writer(
          '/* testCrawlRetirement:siblingCrawl */ INSERT INTO crawls (id, url_id, completed_at, has_pending_embeddings) VALUES ($1, $2, NOW(), false)',
          [siblingCrawlId, urlId],
        )
        await writer(
          '/* testCrawlRetirement:siblingChunk */ INSERT INTO crawl_chunks (crawl_id, order_index, gemini_embedding_2_embedding_created_at) VALUES ($1, 0, NOW())',
          [siblingCrawlId],
        )
        await writer.commit()
      },
    )

    await expect(
      retireMonthlyPartitionCandidate(chunksCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: chunkDrainQuery,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('crawl_chunks__p_2020_01')).resolves.toBe(false)

    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: fixture.unlockedQuery,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('crawls__p_2020_01')).resolves.toBe(false)

    const { rows: siblingChunks } = await fixture.unlockedQuery<{ crawl_id: string }>(
      '/* testCrawlRetirement:readSibling */ SELECT crawl_id FROM crawl_chunks WHERE crawl_id = $1',
      [siblingCrawlId],
    )
    const { rows: links } = await fixture.unlockedQuery<{ last_crawl_id: string | null }>(
      '/* testCrawlRetirement:readLink */ SELECT last_crawl_id FROM user_referral_program_links WHERE id = $1',
      [linkId],
    )
    expect(siblingChunks).toEqual([{ crawl_id: siblingCrawlId }])
    expect(links).toEqual([{ last_crawl_id: null }])
  })

  it('returns cleanup-pending without opening the locked transaction until drain completes', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const urlId = monthUuid(1, 10)
    const crawlIds = [monthUuid(1, 11), monthUuid(1, 12), monthUuid(1, 13)]
    {
      await using tx = await fixture.begin()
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

    const beginSpy = vi.fn<typeof fixture.begin>(fixture.begin)
    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, beginSpy, {
        query: fixture.unlockedQuery,
        drain: { batchSize: 1, maxBatches: 2 },
      }),
    ).resolves.toEqual({
      table: 'crawls',
      partition: 'crawls__p_2020_01',
      outcome: 'refused',
      reason: 'cleanup-pending',
    })
    expect(beginSpy).not.toHaveBeenCalled()
    await expect(fixture.tableExists('crawls__p_2020_01')).resolves.toBe(true)

    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: fixture.unlockedQuery,
        drain: { batchSize: 10, maxBatches: 10 },
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('crawls__p_2020_01')).resolves.toBe(false)
  })

  it('refuses in-flight work at preflight and preserves references if a row becomes in-flight before drain', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const urlId = monthUuid(1, 20)
    const crawlId = monthUuid(1, 21)
    const batchId = monthUuid(1, 22)
    const linkId = monthUuid(1, 23)
    await fixture.seedCrawlGraph({
      urlId,
      crawlId,
      batchId,
      linkId,
      chunkEmbedded: false,
    })

    const beginSpy = vi.fn<typeof fixture.begin>(fixture.begin)
    await expect(
      retireMonthlyPartitionCandidate(chunksCandidate, RETIRE_REFERENCE_DATE, beginSpy, {
        query: fixture.unlockedQuery,
      }),
    ).resolves.toEqual({
      table: 'crawl_chunks',
      partition: 'crawl_chunks__p_2020_01',
      outcome: 'refused',
      reason: 'in-flight',
    })
    expect(beginSpy).not.toHaveBeenCalled()

    const racedQuery = beforePartitionStatement(
      fixture.unlockedQuery,
      'drainMonthlyPartitionReferences:clearReferralCrawls',
      async () => {
        await fixture.unlockedQuery(
          '/* testCrawlRetirement:markPending */ UPDATE crawls SET has_pending_embeddings = true WHERE id = $1',
          [crawlId],
        )
      },
    )
    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: racedQuery,
      }),
    ).resolves.toEqual({
      table: 'crawls',
      partition: 'crawls__p_2020_01',
      outcome: 'refused',
      reason: 'in-flight',
    })
    const { rows } = await fixture.unlockedQuery<{ last_crawl_id: string | null }>(
      '/* testCrawlRetirement:readLink */ SELECT last_crawl_id FROM user_referral_program_links WHERE id = $1',
      [linkId],
    )
    expect(rows).toEqual([{ last_crawl_id: crawlId }])
  })

  it('preserves a referral pointer updated concurrently to a sibling month and defers on lock_timeout', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const urlId = monthUuid(1, 30)
    const oldCrawlId = monthUuid(1, 31)
    const siblingCrawlId = monthUuid(2, 31)
    const linkId = monthUuid(1, 32)
    const feedId = monthUuid(1, 33)
    const rssCrawlId = monthUuid(1, 34)
    {
      await using tx = await fixture.begin()
      await tx('/* testCrawlRetirement:seedUrl */ INSERT INTO urls (id) VALUES ($1)', [urlId])
      await tx(
        '/* testCrawlRetirement:seedCrawls */ INSERT INTO crawls (id, url_id, completed_at, has_pending_embeddings) VALUES ($1, $3, NOW(), false), ($2, $3, NOW(), false)',
        [oldCrawlId, siblingCrawlId, urlId],
      )
      await tx(
        '/* testCrawlRetirement:seedLink */ INSERT INTO user_referral_program_links (id, last_crawl_id) VALUES ($1, $2)',
        [linkId, oldCrawlId],
      )
      await tx('/* testCrawlRetirement:seedFeed */ INSERT INTO rss_feeds (id) VALUES ($1)', [
        feedId,
      ])
      await tx(
        '/* testCrawlRetirement:seedFeedCrawl */ INSERT INTO rss_feed_crawls (id, rss_feed_id) VALUES ($1, $2)',
        [rssCrawlId, feedId],
      )
      await tx.commit()
    }

    const captureOffset = sentryCaptureExceptionMock.mock.calls.length
    const assertDefersWhileLocked = async (
      target: typeof crawlsCandidate,
      lockSql: string,
      params?: unknown[],
    ) => {
      await using reader = await fixture.begin()
      await reader(lockSql, params)
      await expect(
        retireMonthlyPartitionCandidate(target, RETIRE_REFERENCE_DATE, fixture.begin, {
          query: fixture.unlockedQuery,
          lockTimeoutMs: 50,
        }),
      ).resolves.toMatchObject({ outcome: 'refused', reason: 'lock-contention' })
      await reader.commit()
    }
    await assertDefersWhileLocked(
      crawlsCandidate,
      '/* testCrawlRetirement:holdCrawls */ SELECT id FROM crawls LIMIT 1',
    )

    const pointerUpdatedQuery: QueryExecutor = beforePartitionStatement(
      fixture.unlockedQuery,
      'drainMonthlyPartitionReferences:clearReferralCrawls',
      async () => {
        await fixture.unlockedQuery(
          '/* testCrawlRetirement:advanceLink */ UPDATE user_referral_program_links SET last_crawl_id = $2 WHERE id = $1',
          [linkId, siblingCrawlId],
        )
      },
    )
    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: pointerUpdatedQuery,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    const { rows: links } = await fixture.unlockedQuery<{ last_crawl_id: string | null }>(
      '/* testCrawlRetirement:readLink */ SELECT last_crawl_id FROM user_referral_program_links WHERE id = $1',
      [linkId],
    )
    expect(links).toEqual([{ last_crawl_id: siblingCrawlId }])

    await assertDefersWhileLocked(
      rssCandidate,
      '/* testCrawlRetirement:holdRss */ SELECT id FROM rss_feed_crawls LIMIT 1',
    )
    await assertDefersWhileLocked(
      rssCandidate,
      '/* testCrawlRetirement:holdFeed */ SELECT id FROM rss_feeds WHERE id = $1',
      [feedId],
    )
    expect(sentryCaptureExceptionMock.mock.calls).toHaveLength(captureOffset)

    await expect(
      retireMonthlyPartitionCandidate(rssCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: fixture.unlockedQuery,
        lockTimeoutMs: 500,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('rss_feed_crawls__p_2020_01')).resolves.toBe(false)
  })
})
