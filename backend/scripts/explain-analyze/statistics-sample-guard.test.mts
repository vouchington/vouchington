import { describe, expect, it } from 'vitest'
import {
  describeSampleOverflow,
  findSampleOverflows,
  type RelationRead,
  type RelationStatistics,
} from './statistics-sample-guard.mts'

const read: RelationRead = { relation: 'copyright_notices', conditions: '(status = $1)' }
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
    expect(describeSampleOverflow('copyright-notices', overflow!)).toContain(
      'Shrink the copyright_notices seed, or raise the statistics target',
    )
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
