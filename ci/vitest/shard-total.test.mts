import { execFileSync } from 'node:child_process'
import { globSync, mkdtempDisposableSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { GITHUB_MATRIX_MAX_JOBS } from '../shard-limits.mts'
import { encodeSelection } from '../test-plan/selection.mts'
import { planJobShardFiles } from './shard-files.mts'
import {
  parseFilesPerShardOverride,
  resolveShardTotalFromSuiteCount,
  withBudgetShard,
} from './shard-total.mts'

describe('resolveShardTotal', () => {
  it('derives a capped total from the live file-count suite', () => {
    expect(resolveShardTotalFromSuiteCount('test-backend-unit', 421)).toBe(2)
    expect(resolveShardTotalFromSuiteCount('test-web-api', 100_000)).toBe(GITHUB_MATRIX_MAX_JOBS)
  })

  it('gives the full backend-unit suite a shard for each kind of file', () => {
    expect(withBudgetShard('test-backend-unit', 1)).toBe(2)
    expect(withBudgetShard('test-backend-unit', 12)).toBe(12)
    expect(withBudgetShard('test-web', 1)).toBe(1)
  })

  it('fails closed when a file-count suite is missing or nonpositive', () => {
    expect(() => resolveShardTotalFromSuiteCount('test-web')).toThrow(
      /live suite file count for test-web/,
    )
    expect(() => resolveShardTotalFromSuiteCount('test-web', 0)).toThrow(
      /live suite file count for test-web/,
    )
  })

  it('rejects a job without a registered sharding policy', () => {
    expect(() => resolveShardTotalFromSuiteCount('test-tooling', 10)).toThrow(
      /No sharding policy is registered for test-tooling/,
    )
  })

  it('uses the fixed integration total without counting files', () => {
    expect(resolveShardTotalFromSuiteCount('test-web-integration')).toBe(1)
  })

  it('rejects a malformed files-per-shard override', () => {
    expect(parseFilesPerShardOverride('')).toBeUndefined()
    expect(parseFilesPerShardOverride(undefined)).toBeUndefined()
    for (const override of ['0', '-1', '1.5']) {
      expect(() => parseFilesPerShardOverride(override)).toThrow(/files-per-shard override/)
    }
  })

  it('honors a files-per-shard override for a file-count job', () => {
    expect(resolveShardTotalFromSuiteCount('test-web', 1600, '200')).toBe(8)
  })

  it('ignores a files-per-shard override for a fixed job', () => {
    expect(resolveShardTotalFromSuiteCount('test-web-integration', undefined, '1')).toBe(1)
    expect(resolveShardTotalFromSuiteCount('test-web-integration', undefined, 'garbage')).toBe(1)
  })
})

describe('shard-total CLI for a selection with budget and other files', () => {
  const script = fileURLToPath(new URL('shard-total.mts', import.meta.url))
  const budget = 'backend/api/route-staff-budget.test.mts'
  const selectionOf = (ordinary: number) => [
    budget,
    ...Array.from({ length: ordinary }, (_, i) => `backend/file-${i}.test.mts`),
  ]
  const shardTotal = (selected: string[], override = '') => {
    const stdout = execFileSync(process.execPath, [script, 'test-backend-unit'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        CI_TEST_SELECTION: encodeSelection(selected),
        FILES_PER_SHARD_OVERRIDE: override,
        GITHUB_OUTPUT: '',
      },
    })
    return Number(/shard-total=(\d+)/.exec(stdout)?.[1])
  }

  it('plans a manual budget trial as one reserved shard without full-suite evidence', () => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'voucha-budget-trial-'))
    const output = join(fixture.path, 'output')
    const env = { GITHUB_OUTPUT: output, GITHUB_EVENT_NAME: 'workflow_dispatch' }
    execFileSync(process.execPath, ['ci/vitest/budget-shard.mts'], { env })
    const files = [
      ...globSync('backend/api/route-*-budget.test.mts'),
      'backend/api/v1/platform-stats/platform-stats.test.mts',
    ]
    const selection = encodeSelection(files.toSorted())
    expect(readFileSync(output, 'utf8')).toBe(`selection=${selection}\n`)
    const options = { env: { ...env, CI_TEST_SELECTION: selection } }
    execFileSync(process.execPath, [script, 'test-backend-unit'], options)
    execFileSync(process.execPath, ['ci/vitest/shard-files.mts', 'test-backend-unit', '1'], options)
    expect(readFileSync(output, 'utf8')).toContain(
      'shard-total=1\nfull-suite=false\nbudget-shard=1\nshard-files={}\n',
    )
  })

  it.each([
    [1, '', 420],
    [420, '', 420],
    [421, '', 420],
    [835, '', 420],
    [841, '', 420],
    [1600, '680', 680],
  ])('keeps %i other files within the per-shard limit', (ordinary, override, limit) => {
    const selected = selectionOf(ordinary)
    const timings = Object.fromEntries(selected.map(file => [file, 1]))
    const total = shardTotal(selected, override)
    const lists = Object.values(
      planJobShardFiles('test-backend-unit', selected, timings, total).shardFiles,
    )

    expect(lists).toHaveLength(Math.ceil(ordinary / limit))
    for (const list of lists) expect(list.split(' ').length).toBeLessThanOrEqual(limit)
  })

  it('adds no shard when the selection has one kind of file', () => {
    expect(shardTotal([budget])).toBe(1)
    expect(shardTotal(selectionOf(835).slice(1))).toBe(2)
  })

  it('splits a selection dominated by isolated workers before reserving the budget shard', () => {
    const mocks = Array.from({ length: 180 }, (_, i) => `backend/${i}.mock.test.mts`)
    const isolated = [...mocks, 'backend/test.real-glide.test.mts']
    expect(shardTotal(mocks)).toBe(1)
    expect(shardTotal(isolated)).toBe(2)
    expect(shardTotal([budget, ...isolated])).toBe(3)
    expect(shardTotal(isolated, '300')).toBe(1)
  })

  it('stays within the matrix cap', () => {
    expect(shardTotal(selectionOf(GITHUB_MATRIX_MAX_JOBS), '1')).toBe(GITHUB_MATRIX_MAX_JOBS)
  })
})
