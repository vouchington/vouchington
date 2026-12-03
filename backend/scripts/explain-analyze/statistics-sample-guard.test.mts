import { describe, expect, it } from 'vitest'
import type { ExplainResult } from '@vouchington/explain-plan'
import { findStaleSampleBaseline, findUncoveredOverflows } from './statistics-sample-baseline.mts'
import {
  findSampleOverflows,
  MissingStatisticsError,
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
    expect(() => findSampleOverflows([read], [], 100)).toThrow(MissingStatisticsError)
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

  it('fails a table missing from the baseline', () => {
    const [found] = findUncoveredOverflows([overflow(42_000)], {})
    expect(found?.recorded).toBeUndefined()
    expect(found?.overflow).toMatchObject({ table: 'topics', reltuples: 42_000 })
  })

  it('accepts a recorded table within 10% growth', () => {
    expect(findUncoveredOverflows([overflow(46_200)], { topics: 42_000 })).toEqual([])
  })

  it('fails a recorded table that grew more than 10%', () => {
    expect(findUncoveredOverflows([overflow(46_201)], { topics: 42_000 })[0]?.recorded).toBe(42_000)
  })
})

describe('findStaleSampleBaseline', () => {
  const observed = {
    sample_overflow_rows: { topics: 42_000 },
  } as unknown as ExplainResult

  it('accepts a baseline whose tables are all still over the limit', () => {
    expect(findStaleSampleBaseline([observed], { topics: 42_000 })).toEqual([])
  })

  it('lists a baseline table no capture read over the limit', () => {
    expect(findStaleSampleBaseline([observed], { topics: 42_000, urls: 34_000 })).toEqual(['urls'])
  })
})
