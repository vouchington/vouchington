import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import {
  assertNoStaleSampleBaseline,
  describeSampleOverflow,
  findUncoveredOverflows,
} from './statistics-sample-baseline.mts'
import {
  findSampleOverflows,
  type RelationRead,
  type RelationStatistics,
} from './statistics-sample-guard.mts'

const read: RelationRead = {
  relation: 'copyright_notices',
  table: 'copyright_notices',
  conditions: '(status = $1)',
}
const stats = (reltuples: number, statusTarget: number): RelationStatistics => ({
  relation: 'copyright_notices',
  reltuples,
  columnTargets: { status: statusTarget, id: -1 },
})

describe('findSampleOverflows', () => {
  it('accepts a table at the sample limit', () => {
    expect(findSampleOverflows([read], [stats(30_000, -1)], 100)).toEqual([])
  })

  it('rejects a table over the limit and names the sample size', () => {
    const [overflow] = findSampleOverflows([read], [stats(42_154, -1)], 100)
    expect(overflow).toMatchObject({ reltuples: 42_154, sampleLimit: 30_000 })
  })

  it('fails a gated read with no statistics row instead of skipping it', () => {
    expect(() => findSampleOverflows([read], [], 100)).toThrow('no pg_class statistics row')
  })

  it('accepts an oversized table whose gated column target covers it', () => {
    expect(findSampleOverflows([read], [stats(42_154, 200)], 100)).toEqual([])
  })

  it('rejects an oversized table whose gated column target is still too low', () => {
    const [overflow] = findSampleOverflows([read], [stats(42_154, 120)], 100)
    expect(overflow?.uncoveredColumns).toEqual(['status'])
  })

  it('rejects an oversized table with no identifiable gated column', () => {
    const [overflow] = findSampleOverflows([{ ...read, conditions: '' }], [stats(42_154, 200)], 100)
    expect(overflow?.uncoveredColumns).toEqual([])
  })
})

describe('findUncoveredOverflows', () => {
  const overflow = (reltuples: number) => ({
    relation: 'topics',
    table: 'topics',
    reltuples,
    sampleLimit: 30_000,
    uncoveredColumns: [],
  })

  it('fails a table missing from the baseline and says to bound the query', () => {
    const [found] = findUncoveredOverflows([overflow(42_000)], {})
    expect(found?.recorded).toBeUndefined()
    const message = describeSampleOverflow('sitemap-topics-page', found!.overflow)
    expect(message).toContain('scenario sitemap-topics-page gates a read of topics with 42000 rows')
    expect(message).toContain('Make the query bounded')
  })

  it('accepts a recorded table within 10% growth', () => {
    expect(findUncoveredOverflows([overflow(46_200)], { topics: 42_000 })).toEqual([])
  })

  it('fails a recorded table that grew more than 10%', () => {
    expect(findUncoveredOverflows([overflow(46_201)], { topics: 42_000 })[0]?.recorded).toBe(42_000)
  })
})

describe('assertNoStaleSampleBaseline', () => {
  const observed = {
    sample_overflow_rows: { topics: 42_000 },
  } as unknown as ExplainResult

  it('accepts a baseline whose tables are all still over the limit', () => {
    expect(() => assertNoStaleSampleBaseline([observed], { topics: 42_000 })).not.toThrow()
  })

  it('fails a baseline table no capture read over the limit', () => {
    expect(() => assertNoStaleSampleBaseline([observed], { topics: 42_000, urls: 34_000 })).toThrow(
      'urls',
    )
  })
})
