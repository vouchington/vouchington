import { describe, expect, it } from 'vitest'

import { VITEST_MAX_SHARD_LIST_CHARS, planVitestShardFiles } from './shard-files.mts'

const files = ['a/a.test.mts', 'b/b.test.mts', 'c/c.test.mts', 'd/d.test.mts']

describe('planVitestShardFiles', () => {
  it('splits every file into exactly one non-empty shard, balancing recorded time', () => {
    const timings = {
      'a/a.test.mts': 90,
      'b/b.test.mts': 30,
      'c/c.test.mts': 30,
      'd/d.test.mts': 30,
    }
    const { shardFiles, fallbackReason } = planVitestShardFiles(files, timings, 2)
    expect(fallbackReason).toBeUndefined()
    expect(shardFiles).toEqual({
      '1': 'a/a.test.mts',
      '2': 'b/b.test.mts c/c.test.mts d/d.test.mts',
    })
  })

  it('falls back when there are no fresh timings', () => {
    expect(planVitestShardFiles(files, undefined, 2).shardFiles).toEqual({})
  })

  it('falls back when timings cover fewer than half of the current files', () => {
    const plan = planVitestShardFiles(files, { 'a/a.test.mts': 5 }, 2)
    expect(plan.shardFiles).toEqual({})
    expect(plan.fallbackReason).toContain('1 of 4')
  })

  it('plans at exactly half coverage, giving untimed files the median', () => {
    const plan = planVitestShardFiles(files, { 'a/a.test.mts': 5, 'b/b.test.mts': 5 }, 2)
    expect(plan.fallbackReason).toBeUndefined()
    expect(Object.values(plan.shardFiles).join(' ').split(' ').toSorted()).toEqual(files)
  })

  it('falls back when more shards than files are requested', () => {
    expect(planVitestShardFiles(files, { 'a/a.test.mts': 1 }, 5).shardFiles).toEqual({})
  })

  it('falls back when zero-second timings would leave a shard empty', () => {
    const timings = Object.fromEntries(files.map(file => [file, 0]))
    const plan = planVitestShardFiles(files, timings, 2)
    expect(plan.shardFiles).toEqual({})
    expect(plan.fallbackReason).toContain('would be empty')
  })

  it('falls back when a shard list would not fit in one environment variable', () => {
    const long = ['a', 'b'].map(
      prefix => `${prefix}/${'x'.repeat(VITEST_MAX_SHARD_LIST_CHARS)}.test.mts`,
    )
    const plan = planVitestShardFiles(long, { [long[0]!]: 1, [long[1]!]: 1 }, 1)
    expect(plan.shardFiles).toEqual({})
    expect(plan.fallbackReason).toContain('characters long')
  })

  it('falls back when a file path is a substring of another, since Vitest matches substrings', () => {
    const overlapping = ['x/a.test.mts', 'y/x/a.test.mts', 'z/z.test.mts']
    const timings = Object.fromEntries(overlapping.map(file => [file, 1]))
    const plan = planVitestShardFiles(overlapping, timings, 2)
    expect(plan.shardFiles).toEqual({})
    expect(plan.fallbackReason).toContain('x/a.test.mts')
  })
})
