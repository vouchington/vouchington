import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { encodeSelection } from '../test-plan/selection.mts'
import { VITEST_MAX_SHARD_LIST_CHARS, planVitestShardFiles } from './shard-files.mts'

const files = ['a/a.test.mts', 'b/b.test.mts', 'c/c.test.mts', 'd/d.test.mts']

describe('shard-files CLI', () => {
  it('runs overlapping selected paths exactly once across the matrix without timings', () => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'voucha-vitest-shards-'))
    const selected = ['web/a.test.ts', 'web/nested/web/a.test.ts']
    mkdirSync(join(fixture.path, 'web/nested/web'), { recursive: true })
    const log = join(fixture.path, 'executed')
    for (const file of selected) {
      writeFileSync(
        join(fixture.path, file),
        `import { appendFileSync } from 'node:fs'
        test('fixture', () => appendFileSync(${JSON.stringify(log)}, '${file}\\n'))`,
      )
    }
    const output = join(fixture.path, 'github-output')
    execFileSync(process.execPath, ['ci/vitest/shard-files.mts', 'test-web', '2'], {
      env: { CI_TEST_SELECTION: encodeSelection(selected), GITHUB_OUTPUT: output },
    })
    const lists = JSON.parse(readFileSync(output, 'utf8').slice('shard-files='.length)) as Record<
      string,
      string
    >
    for (const shard of [1, 2]) {
      execFileSync(
        'bash',
        [
          '-c',
          'source ci/test-plan/vitest-args.sh && run_vitest_with_selection "$@"',
          'bash',
          process.execPath,
          'node_modules/vitest/vitest.mjs',
          'run',
          '--root',
          fixture.path,
          '--globals',
        ],
        {
          env: {
            ...process.env,
            CI_TEST_SELECTION: '',
            CI_SHARD_FILES: lists[shard] ?? '',
            CI_SHARD: `${shard}/2`,
          },
        },
      )
    }
    expect(readFileSync(log, 'utf8').trim().split('\n').toSorted()).toEqual(selected)
  })

  it('assigns a planned web integration file before workspace dependencies are installed', () => {
    using checkout = mkdtempDisposableSync(join(tmpdir(), 'voucha-vitest-shards-'))
    const root = fileURLToPath(new URL('../../', import.meta.url))
    for (const source of [
      'ci/assign-shards.mts',
      'ci/run-vitest-project-group.mts',
      'ci/shard-timings.mts',
      'ci/test-plan',
      'ci/vitest',
      'ci/vitest-cli-timeout-policy.mts',
      'test-helpers/vitest-config',
    ]) {
      cpSync(join(root, source), join(checkout.path, source), { recursive: true })
    }
    writeFileSync(join(checkout.path, 'vitest.config.mts'), "import 'vitest/config'\n")

    const selected = 'integration-tests/web/tests/__tests__/web.test.mts'
    const output = join(checkout.path, 'github-output')
    execFileSync(process.execPath, ['ci/vitest/shard-files.mts', 'test-web-integration', '1'], {
      cwd: checkout.path,
      env: { CI_TEST_SELECTION: encodeSelection([selected]), GITHUB_OUTPUT: output },
    })

    expect(readFileSync(output, 'utf8')).toBe(`shard-files=${JSON.stringify({ '1': selected })}\n`)
  })
})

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
