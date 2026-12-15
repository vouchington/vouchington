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
import { drainMonthlyPartitionReferences } from './drain-monthly-partition-references.mts'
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
    const linkId = monthUuid(1, 4)
    await fixture.seedCrawlGraph({
      urlId,
      crawlId,
      batchId: monthUuid(1, 3),
      linkId,
      discoveryRowId: monthUuid(1, 5),
      chunkEmbedded: true,
    })

    const chunkDrainQuery = beforePartitionStatement(
      fixture.unlockedQuery,
      'drainMonthlyPartitionReferences:deleteChunkBatchEntities',
      () => fixture.insertCrawlAndChunk(urlId, siblingCrawlId),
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

    await expect(fixture.readChunkIds(siblingCrawlId)).resolves.toEqual([
      { crawl_id: siblingCrawlId },
    ])
    await expect(fixture.readReferralLinkCrawlIds(linkId)).resolves.toEqual([
      { last_crawl_id: null },
    ])
  })

  it('returns cleanup-pending without opening the locked transaction until drain completes', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    await fixture.seedBulkReferralCrawls(monthUuid(1, 10), [
      monthUuid(1, 11),
      monthUuid(1, 12),
      monthUuid(1, 13),
    ])

    const beginSpy = vi.fn<typeof fixture.begin>(fixture.begin)
    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, beginSpy, {
        query: fixture.unlockedQuery,
        drain: { batchSize: 1, maxBatches: 4 },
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
        drain: { batchSize: 1, maxBatches: 4 },
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('crawls__p_2020_01')).resolves.toBe(false)
  })

  it('refuses in-flight work at preflight and preserves references if a row becomes in-flight before drain', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const crawlId = monthUuid(1, 21)
    const linkId = monthUuid(1, 23)
    await fixture.seedCrawlGraph({
      urlId: monthUuid(1, 20),
      crawlId,
      batchId: monthUuid(1, 22),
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
        await fixture.markCrawlPending(crawlId)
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
    await expect(fixture.readReferralLinkCrawlIds(linkId)).resolves.toEqual([
      { last_crawl_id: crawlId },
    ])
  })

  it('preserves a referral pointer updated concurrently to a sibling month and defers on lock_timeout', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const siblingCrawlId = monthUuid(2, 31)
    const linkId = monthUuid(1, 32)
    const feedId = monthUuid(1, 33)
    await fixture.seedReferralAndRss({
      urlId: monthUuid(1, 30),
      crawlIds: [monthUuid(1, 31), siblingCrawlId],
      linkId,
      feedId,
      rssCrawlId: monthUuid(1, 34),
    })

    const captureOffset = sentryCaptureExceptionMock.mock.calls.length
    const assertDefersWhileLocked = async (
      candidate: typeof crawlsCandidate,
      lockTarget: 'crawls' | 'rss_feed_crawls' | 'rss_feeds',
    ) => {
      await using reader = await fixture.holdTableLock(lockTarget, feedId)
      await expect(
        retireMonthlyPartitionCandidate(candidate, RETIRE_REFERENCE_DATE, fixture.begin, {
          query: fixture.unlockedQuery,
          lockTimeoutMs: 50,
        }),
      ).resolves.toMatchObject({ outcome: 'refused', reason: 'lock-contention' })
      await reader.commit()
    }
    await assertDefersWhileLocked(crawlsCandidate, 'crawls')

    const pointerUpdatedQuery: QueryExecutor = beforePartitionStatement(
      fixture.unlockedQuery,
      'drainMonthlyPartitionReferences:clearReferralCrawls',
      async () => {
        await fixture.advanceReferralLink(linkId, siblingCrawlId)
      },
    )
    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: pointerUpdatedQuery,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.readReferralLinkCrawlIds(linkId)).resolves.toEqual([
      { last_crawl_id: siblingCrawlId },
    ])

    await assertDefersWhileLocked(rssCandidate, 'rss_feed_crawls')
    await assertDefersWhileLocked(rssCandidate, 'rss_feeds')
    expect(sentryCaptureExceptionMock.mock.calls).toHaveLength(captureOffset)

    await expect(
      retireMonthlyPartitionCandidate(rssCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: fixture.unlockedQuery,
        lockTimeoutMs: 500,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('rss_feed_crawls__p_2020_01')).resolves.toBe(false)
  })

  it('drains retained embedded crawl chunks from policy while preserving un-embedded chunks', async () => {
    const fixture = await createCrawlRetirementRaceFixture()
    const embeddedCrawlId = monthUuid(1, 41)
    const pendingCrawlId = monthUuid(1, 42)
    await fixture.seedCrawlGraph({
      urlId: monthUuid(1, 40),
      crawlId: embeddedCrawlId,
      batchId: monthUuid(1, 43),
      linkId: monthUuid(1, 44),
      discoveryRowId: monthUuid(1, 45),
      chunkEmbedded: true,
    })
    await fixture.seedCrawlGraph({
      urlId: monthUuid(1, 46),
      crawlId: pendingCrawlId,
      batchId: monthUuid(1, 47),
      linkId: monthUuid(1, 48),
      discoveryRowId: monthUuid(1, 49),
      chunkEmbedded: false,
    })

    await expect(
      drainMonthlyPartitionReferences(fixture.unlockedQuery, crawlsCandidate, {
        batchSize: 10,
        maxBatches: 10,
      }),
    ).resolves.toMatchObject({ pending: false })

    await expect(fixture.readChunkIds(embeddedCrawlId)).resolves.toEqual([])
    await expect(fixture.readChunkIds(pendingCrawlId)).resolves.toEqual([
      { crawl_id: pendingCrawlId },
    ])

    await fixture.markChunkEmbedded(pendingCrawlId)
    await expect(
      retireMonthlyPartitionCandidate(crawlsCandidate, RETIRE_REFERENCE_DATE, fixture.begin, {
        query: fixture.unlockedQuery,
      }),
    ).resolves.toMatchObject({ outcome: 'dropped' })
    await expect(fixture.tableExists('crawls__p_2020_01')).resolves.toBe(false)
    await expect(fixture.readChunkIds(pendingCrawlId)).resolves.toEqual([])
  })
})
