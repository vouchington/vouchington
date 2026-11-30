import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  isRunnablePlaywrightSpec,
  planPlaywrightShards,
  playwrightShardTotal,
  runnablePlaywrightSpecs,
  shardMatrix,
} from './shard-total.mts'

describe('isRunnablePlaywrightSpec', () => {
  it.each([
    ['playwright/tests/login.spec.mts', true],
    ['playwright/tests/nested/flow.spec.mts', true],
    ['playwright/tests/helpers.mts', false],
    ['playwright/fixtures/login.spec.mts', false],
    ['web/app/page.spec.mts', false],
  ])('classifies %s as runnable=%s', (file, runnable) => {
    expect(isRunnablePlaywrightSpec(file)).toBe(runnable)
  })
})

describe('playwrightShardTotal', () => {
  it('uses one shard for zero through 32 runnable spec files', () => {
    expect(playwrightShardTotal(0)).toBe(1)
    expect(playwrightShardTotal(1)).toBe(1)
    expect(playwrightShardTotal(32)).toBe(1)
  })

  it('adds a shard as the spec count crosses each execution-budget boundary', () => {
    expect(playwrightShardTotal(33)).toBe(2)
    expect(playwrightShardTotal(65)).toBe(2)
    expect(playwrightShardTotal(66)).toBe(3)
    expect(playwrightShardTotal(98)).toBe(3)
    expect(playwrightShardTotal(99)).toBe(4)
  })

  it('resolves the 352-spec suite to the eleven shards that keep the slowest near 285 seconds', () => {
    expect(playwrightShardTotal(352)).toBe(11)
  })

  it('uses a valid explicit override instead of the runtime heuristic', () => {
    expect(playwrightShardTotal(30_721, '4')).toBe(4)
    expect(playwrightShardTotal(1, '256')).toBe(256)
    expect(playwrightShardTotal(33, '')).toBe(2)
  })

  it.each(['0', '-1', '1.5', ' 4 ', '257', 'not-a-number'])(
    'rejects invalid override %s',
    override => {
      expect(() => playwrightShardTotal(1, override)).toThrow(/Playwright shard-total override/)
    },
  )

  it.each([-1, 1.5, Number.NaN])('rejects invalid runnable spec count %s', specFileCount => {
    expect(() => playwrightShardTotal(specFileCount)).toThrow(
      /runnable Playwright spec count must be a non-negative integer/,
    )
  })

  it('rejects a computed shard total above the GitHub matrix limit', () => {
    expect(() => playwrightShardTotal(30_721)).toThrow(
      /computed Playwright shard total must not exceed 256/,
    )
  })
})

describe('runnablePlaywrightSpecs', () => {
  it('counts only nested runnable specs inside its supplied worktree', () => {
    const directory = mkdtempSync(join(tmpdir(), 'playwright-spec-count-'))
    try {
      mkdirSync(join(directory, 'playwright/tests/nested'), { recursive: true })
      mkdirSync(join(directory, 'playwright/fixtures'), { recursive: true })
      for (const file of [
        'playwright/tests/one.spec.mts',
        'playwright/tests/nested/two.spec.mts',
        'playwright/tests/helpers.mts',
        'playwright/fixtures/ignored.spec.mts',
      ])
        writeFileSync(join(directory, file), '')
      expect(runnablePlaywrightSpecs(directory)).toEqual([
        'playwright/tests/nested/two.spec.mts',
        'playwright/tests/one.spec.mts',
      ])
    } finally {
      rmSync(directory, { force: true, recursive: true })
    }
  })
})

describe('shard-total CLI', () => {
  it('writes the override shard total to GITHUB_OUTPUT', () => {
    const directory = mkdtempSync(join(tmpdir(), 'playwright-shard-total-'))
    const outputPath = join(directory, 'github-output')
    writeFileSync(outputPath, '')
    const result = spawnSync(process.execPath, ['ci/playwright/shard-total.mts'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_OUTPUT: outputPath,
        GITHUB_WORKSPACE: directory,
        SHARD_TOTAL_OVERRIDE: '3',
      },
    })
    const output = readFileSync(outputPath, 'utf8')
    rmSync(directory, { force: true, recursive: true })

    expect(result.status).toBe(0)
    expect(output).toBe('shard-total=3\nshard-matrix=[1,2,3]\nshard-files={}\n')
  })

  it('fails without writing outputs for an invalid override', () => {
    const directory = mkdtempSync(join(tmpdir(), 'playwright-shard-total-'))
    const outputPath = join(directory, 'github-output')
    writeFileSync(outputPath, '')
    const result = spawnSync(process.execPath, ['ci/playwright/shard-total.mts'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_OUTPUT: outputPath,
        GITHUB_WORKSPACE: directory,
        SHARD_TOTAL_OVERRIDE: '257',
      },
    })
    const output = readFileSync(outputPath, 'utf8')
    rmSync(directory, { force: true, recursive: true })

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Playwright shard-total override must not exceed 256')
    expect(output).toBe('')
  })
})

describe('shard-total CLI timings', () => {
  function run(timings: object | string | undefined) {
    const directory = mkdtempSync(join(tmpdir(), 'playwright-shard-total-timings-'))
    mkdirSync(join(directory, 'playwright/tests'), { recursive: true })
    for (const name of ['a', 'b', 'c'])
      writeFileSync(join(directory, `playwright/tests/${name}.spec.mts`), '')
    const outputPath = join(directory, 'github-output')
    writeFileSync(outputPath, '')
    const timingsPath = join(directory, 'timings.json')
    if (timings !== undefined)
      writeFileSync(timingsPath, typeof timings === 'string' ? timings : JSON.stringify(timings))
    const result = spawnSync(process.execPath, ['ci/playwright/shard-total.mts'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_OUTPUT: outputPath,
        GITHUB_WORKSPACE: directory,
        PLAYWRIGHT_TIMINGS_FILE: timingsPath,
        SHARD_TOTAL_OVERRIDE: '2',
      },
    })
    const output = readFileSync(outputPath, 'utf8')
    rmSync(directory, { force: true, recursive: true })
    return { status: result.status, output }
  }

  it('writes per-shard file lists from fresh timings', () => {
    const { status, output } = run({
      generatedAt: new Date().toISOString(),
      seconds: {
        'playwright/tests/a.spec.mts': 90,
        'playwright/tests/b.spec.mts': 60,
        'playwright/tests/c.spec.mts': 50,
      },
    })
    expect(status).toBe(0)
    expect(output).toBe(
      'shard-total=2\nshard-matrix=[1,2]\n' +
        'shard-files={"1":"playwright/tests/a.spec.mts","2":"playwright/tests/b.spec.mts playwright/tests/c.spec.mts"}\n',
    )
  })

  it.each([
    ['missing', undefined],
    ['unparseable', '{'],
    [
      'stale',
      { generatedAt: '2020-01-01T00:00:00Z', seconds: { 'playwright/tests/a.spec.mts': 1 } },
    ],
  ])('writes no file lists for %s timings so shards use --shard=i/n', (_name, timings) => {
    const { status, output } = run(timings)
    expect(status).toBe(0)
    expect(output).toBe('shard-total=2\nshard-matrix=[1,2]\nshard-files={}\n')
  })
})

describe('shardMatrix', () => {
  it('lists every one-based shard index', () => {
    expect(shardMatrix(1)).toEqual([1])
    expect(shardMatrix(4)).toEqual([1, 2, 3, 4])
  })
})

describe('planPlaywrightShards', () => {
  const specs = Array.from({ length: 10 }, (_, index) => `playwright/tests/spec-${index}.spec.mts`)
  const uniform = (seconds: number) => Object.fromEntries(specs.map(spec => [spec, seconds]))

  it('sizes the shard count as recorded total over workers times the per-shard budget', () => {
    // 10 specs x 180 s = 1800 s; 1800 / (3 workers x 200 s) = exactly 3 shards.
    expect(planPlaywrightShards(specs, uniform(180)).shardTotal).toBe(3)
    // One more second of total time crosses the boundary into a fourth shard.
    expect(planPlaywrightShards(specs, { ...uniform(180), [specs[0]!]: 181 }).shardTotal).toBe(4)
    expect(planPlaywrightShards(specs, uniform(1)).shardTotal).toBe(1)
  })

  it('counts a spec with no timing at the median when sizing the total', () => {
    const timings = Object.fromEntries(specs.slice(0, 9).map(spec => [spec, 180]))
    expect(planPlaywrightShards(specs, timings).shardTotal).toBe(3)
  })

  it('lists every spec once across the shard lists', () => {
    const { shardTotal, shardFiles } = planPlaywrightShards(specs, uniform(180))
    expect(Object.keys(shardFiles)).toEqual(['1', '2', '3'])
    expect(shardTotal).toBe(3)
    expect(
      Object.values(shardFiles)
        .flatMap(files => files.split(' '))
        .toSorted(),
    ).toEqual([...specs].toSorted())
  })

  it('never makes more shards than specs, so no shard is empty', () => {
    const plan = planPlaywrightShards(specs.slice(0, 2), uniform(10_000), undefined)
    expect(plan.shardTotal).toBe(2)
    expect(planPlaywrightShards(specs, uniform(180), '9').shardTotal).toBe(9)
    expect(planPlaywrightShards(specs, uniform(180), '200').shardTotal).toBe(10)
  })

  it('falls back to count-based sharding with no file lists when timings are missing', () => {
    expect(planPlaywrightShards(specs, undefined)).toEqual({ shardTotal: 1, shardFiles: {} })
    const many = Array.from({ length: 352 }, (_, index) => `playwright/tests/s${index}.spec.mts`)
    expect(planPlaywrightShards(many, undefined)).toEqual({ shardTotal: 11, shardFiles: {} })
  })

  it('falls back when the timings cover fewer than half of the current specs', () => {
    const thin = Object.fromEntries(specs.slice(0, 4).map(spec => [spec, 500]))
    expect(planPlaywrightShards(specs, thin)).toEqual({ shardTotal: 1, shardFiles: {} })
    const enough = Object.fromEntries(specs.slice(0, 5).map(spec => [spec, 500]))
    expect(Object.keys(planPlaywrightShards(specs, enough).shardFiles).length).toBeGreaterThan(0)
  })
})
