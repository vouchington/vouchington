import { describe, expect, it } from 'vitest'

import { assignShards, medianSeconds, secondsPerFile } from './assign-shards.mts'

const timings = { 'a.mts': 90, 'b.mts': 60, 'c.mts': 50, 'd.mts': 40, 'e.mts': 30, 'f.mts': 10 }
const files = Object.keys(timings)

function loads(shards: string[][], seconds: Record<string, number>): number[] {
  return shards.map(shard => shard.reduce((sum, file) => sum + seconds[file]!, 0))
}

describe('assignShards', () => {
  it('gives each file, slowest first, to the least-loaded shard', () => {
    // Walk: a->0 (90), b->1 (60), c->1 (110), d->0 (130), e->1 (140), f->0 (140).
    expect(assignShards(files, timings, 2)).toEqual([
      ['a.mts', 'd.mts', 'f.mts'],
      ['b.mts', 'c.mts', 'e.mts'],
    ])
  })

  it('balances far better than splitting by count', () => {
    const skewed = { 'big.mts': 100, 'x1.mts': 1, 'x2.mts': 1, 'x3.mts': 1, 'x4.mts': 1 }
    // Count-based splitting would pair 'big' with two small files (102 vs 2).
    const [heavy, light] = loads(assignShards(Object.keys(skewed), skewed, 2), skewed)
    expect([heavy, light]).toEqual([100, 4])
  })

  it('produces the same lists whatever order the files arrive in', () => {
    const forward = assignShards(files, timings, 3)
    expect(assignShards(files.toReversed(), timings, 3)).toEqual(forward)
    expect(assignShards([...files.slice(3), ...files.slice(0, 3)], timings, 3)).toEqual(forward)
  })

  it('breaks time ties by path and shard ties by the lowest index', () => {
    const tied = { 'z.mts': 5, 'a.mts': 5, 'm.mts': 5, 'b.mts': 5 }
    expect(assignShards(Object.keys(tied), tied, 2)).toEqual([
      ['a.mts', 'm.mts'],
      ['b.mts', 'z.mts'],
    ])
  })

  it('assigns every file exactly once and leaves no shard empty', () => {
    const shards = assignShards(files, timings, 4)
    expect(shards.every(shard => shard.length > 0)).toBe(true)
    expect(shards.flat().toSorted()).toEqual(files.toSorted())
  })

  it('gives a file with no timing the median of the recorded ones', () => {
    const partial = { 'a.mts': 10, 'b.mts': 30, 'c.mts': 20 }
    const withUnknown = ['a.mts', 'b.mts', 'c.mts', 'unknown.mts']
    expect(secondsPerFile(withUnknown, partial).get('unknown.mts')).toBe(20)
    // unknown (20) ties c (20) and sorts after it by path; b (30) is heaviest.
    expect(assignShards(withUnknown, partial, 2)).toEqual([
      ['b.mts', 'a.mts'],
      ['c.mts', 'unknown.mts'],
    ])
  })

  it('takes the median across an even count of recorded files by averaging the middle two', () => {
    expect(medianSeconds([10, 40, 20, 30])).toBe(25)
    expect(medianSeconds([7])).toBe(7)
  })

  it('cannot find a median when no file has a timing', () => {
    expect(() => assignShards(['a.mts'], {}, 1)).toThrow(/at least one value/)
  })

  it('rejects more shards than files, a bad shard total, and paths with whitespace', () => {
    expect(() => assignShards(files, timings, 7)).toThrow(/exceeds the 6 files/)
    expect(() => assignShards(files, timings, 0)).toThrow(/positive integer/)
    expect(() => assignShards(['a b.mts'], { 'a b.mts': 1 }, 1)).toThrow(/whitespace/)
  })
})
