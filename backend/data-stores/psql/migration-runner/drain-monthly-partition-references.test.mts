import { describe, expect, it, vi } from 'vitest'
import { PARTITION_DROP_POLICIES } from '../config-driven/utils/partition-drop-policies.mts'
import type { QueryExecutor } from '../types.mts'
import {
  drainMonthlyPartitionReferences,
  hasPreDetachReferenceDrain,
} from './drain-monthly-partition-references.mts'
import { buildDrainStatements } from './drain-monthly-partition-sql.mts'

function mockDrainQuery(hasMore: boolean, affected: number) {
  const spy = vi.fn<
    (
      sql: string | { text: string },
      params?: readonly unknown[],
    ) => Promise<{
      rows: { has_more: boolean; affected: number }[]
      rowCount: number
      command: string
      oid: number
      fields: never[]
    }>
  >(async () => ({
    rows: [{ has_more: hasMore, affected }],
    rowCount: 1,
    command: 'SELECT',
    oid: 0,
    fields: [],
  }))
  return { spy, query: spy as unknown as QueryExecutor }
}

const crawlsCandidate = {
  table: 'crawls',
  partition: 'crawls__p_2026_01',
  upperBound: new Date('2026-02-01T00:00:00.000Z'),
}

const chunksCandidate = {
  table: 'crawl_chunks',
  partition: 'crawl_chunks__p_2026_01',
  upperBound: new Date('2026-02-01T00:00:00.000Z'),
}

describe('drainMonthlyPartitionReferences', () => {
  it('identifies only crawl_chunks and crawls as needing pre-detach drain', () => {
    expect(hasPreDetachReferenceDrain('crawl_chunks')).toBe(true)
    expect(hasPreDetachReferenceDrain('crawls')).toBe(true)
    expect(hasPreDetachReferenceDrain('rss_feed_crawls')).toBe(false)
  })

  it('returns immediately without querying for rss_feed_crawls', async () => {
    const query = vi.fn<() => never>()
    await expect(
      drainMonthlyPartitionReferences(query, {
        table: 'rss_feed_crawls',
        partition: 'rss_feed_crawls__p_2026_01',
        upperBound: new Date('2026-02-01T00:00:00.000Z'),
      }),
    ).resolves.toEqual({ pending: false, affectedRows: 0, batchesRun: 0 })
    expect(query).not.toHaveBeenCalled()
  })

  it('rejects invalid bounds, unsafe identifiers, and out-of-range batch options before querying', async () => {
    const query = vi.fn<() => never>()
    await expect(
      drainMonthlyPartitionReferences(query, crawlsCandidate, { batchSize: 0 }),
    ).rejects.toThrow('batchSize')
    await expect(
      drainMonthlyPartitionReferences(query, crawlsCandidate, { maxBatches: 3 }),
    ).rejects.toThrow('maxBatches')
    await expect(
      drainMonthlyPartitionReferences(query, crawlsCandidate, { maxBatches: 51 }),
    ).rejects.toThrow('maxBatches')
    await expect(
      drainMonthlyPartitionReferences(query, {
        ...crawlsCandidate,
        upperBound: new Date('2026-03-01T00:00:00.000Z'),
      }),
    ).rejects.toThrow('Invalid drain range')
    await expect(
      drainMonthlyPartitionReferences(query, {
        ...crawlsCandidate,
        partition: 'crawls__p_2026_01;DROP TABLE crawls',
      }),
    ).rejects.toThrow('Unsafe SQL identifier')
    expect(query).not.toHaveBeenCalled()
  })

  it('runs the bounded crawl_chunks step and stops at maxBatches when more rows remain', async () => {
    const { spy, query } = mockDrainQuery(true, 2)

    const result = await drainMonthlyPartitionReferences(query, chunksCandidate, {
      batchSize: 2,
      maxBatches: 2,
    })

    expect(result).toEqual({ pending: true, affectedRows: 4, batchesRun: 2 })
    expect(spy).toHaveBeenCalledTimes(2)
    const [sql, params] = spy.mock.calls[0]!
    expect(typeof sql === 'string' ? sql : sql.text).toContain(
      'drainMonthlyPartitionReferences:deleteChunkBatchEntities',
    )
    expect(params).toHaveLength(3)
    expect(params?.[2]).toBe(2)
  })

  it('walks all four crawls drain steps in order and finishes when has_more is false', async () => {
    const { spy, query } = mockDrainQuery(false, 1)

    const result = await drainMonthlyPartitionReferences(query, crawlsCandidate, {
      batchSize: 10,
      maxBatches: 10,
    })

    expect(result).toEqual({ pending: false, affectedRows: 4, batchesRun: 4 })
    const annotations = spy.mock.calls.map(([sql]) => {
      const text = typeof sql === 'string' ? sql : sql.text
      return /\/\* ([^*]+) \*\//.exec(text)?.[1]
    })
    expect(annotations).toEqual([
      'drainMonthlyPartitionReferences:clearBatchCrawls',
      'drainMonthlyPartitionReferences:clearReferralCrawls',
      'drainMonthlyPartitionReferences:clearImportDiscoveryCrawls',
      'drainMonthlyPartitionReferences:deleteCrawlChunks',
    ])
  })

  it('marks pending when maxBatches expires at step boundary with remaining steps', async () => {
    const { spy, query } = mockDrainQuery(false, 0)
    spy.mockResolvedValueOnce({
      rows: [{ has_more: true, affected: 1 }],
      rowCount: 1,
      command: 'SELECT',
      oid: 0,
      fields: [],
    })

    const result = await drainMonthlyPartitionReferences(query, crawlsCandidate, {
      batchSize: 10,
      maxBatches: 4,
    })

    expect(result).toEqual({ pending: true, affectedRows: 1, batchesRun: 4 })
  })

  it('generates drain statements from policy cleanups and rejects unsafe identifiers', () => {
    expect(buildDrainStatements('rss_feed_crawls', 'rss_feed_crawls__p_2026_01')).toEqual([])
    expect(buildDrainStatements('unknown_table', 'unknown_table__p_2026_01')).toEqual([])

    for (const [table, partition] of [
      ['crawl_chunks', 'crawl_chunks__p_2026_01'],
      ['crawls', 'crawls__p_2026_01'],
    ] as const) {
      const statements = buildDrainStatements(table, partition)
      const expectedAnnotations = (
        PARTITION_DROP_POLICIES[table]?.preDetachReferenceCleanups ?? []
      ).map(cleanup => cleanup.drainAnnotation)
      expect(expectedAnnotations.length).toBeGreaterThan(0)
      expect(statements.map(sql => /^\/\*\s*([^*]+?)\s*\*\//.exec(sql)?.[1])).toEqual(
        expectedAnnotations,
      )
    }

    expect(() => buildDrainStatements('crawls;SELECT 1', 'crawls__p_2026_01')).toThrow(
      'Unsafe SQL identifier',
    )
    expect(() => buildDrainStatements('crawls', 'crawls__p_2026_01;SELECT 1')).toThrow(
      'Unsafe SQL identifier',
    )
  })
})
