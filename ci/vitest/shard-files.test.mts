import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempDisposableSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { encodeSelection } from '../test-plan/selection.mts'
import {
  resolveShardFiles,
  VITEST_MAX_SHARD_LIST_CHARS,
  planJobShardFiles,
  planVitestShardFiles,
} from './shard-files.mts'

const files = ['a/a.test.mts', 'b/b.test.mts', 'c/c.test.mts', 'd/d.test.mts']

function copyPlanner(path: string) {
  const root = fileURLToPath(new URL('../../', import.meta.url))
  for (const source of [
    'ci/assign-shards.mts',
    'ci/run-vitest-project-group.mts',
    'ci/shard-limits.mts',
    'ci/shard-timings.mts',
    'ci/test-plan',
    'ci/vitest',
    'ci/vitest-cli-timeout-policy.mts',
    'test-helpers/vitest-config',
  ]) {
    cpSync(join(root, source), join(path, source), { recursive: true })
  }
}

describe('backend query-profile evidence', () => {
  it.each([
    ['#9273 bookmark PUT', 4513, 4618],
    ['#8921 signed-in requests', 4550, 4604],
  ] as const)(
    'runs every file for %s on the original 11 shards',
    async (_incident, count, total) => {
      const suite = Array.from({ length: total }, (_, i) => `backend/${i}.test.mts`)
      const plan = await resolveShardFiles(
        'test-backend-unit',
        suite.slice(0, count),
        11,
        'merge_group',
        async () => suite,
      )
      expect(plan.fullSuite).toBe(true)
      expect(plan.files).toEqual(suite)
    },
  )

  it.each([
    ['merge_group', 4400, 4618],
    ['merge_group', 4513, 4621],
    ['pull_request', 4513, 4618],
  ] as const)('keeps %s selection of %i/%i partial', async (event, count, total) => {
    const suite = Array.from({ length: total }, (_, i) => `backend/${i}.test.mts`)
    const selected = suite.slice(0, count)
    expect(
      await resolveShardFiles('test-backend-unit', selected, 11, event, async () => suite),
    ).toEqual({ files: selected, fullSuite: false })
  })
})

describe('merge-group completion with a reserved budget shard', () => {
  it('keeps a one-shard selection partial when completing it would add budget files', async () => {
    const selected = Array.from({ length: 99 }, (_, i) => `backend/${i}.test.mts`)
    const suite = [...selected, 'backend/api/route-staff-budget.test.mts']
    expect(
      await resolveShardFiles('test-backend-unit', selected, 1, 'merge_group', async () => suite),
    ).toEqual({ files: selected, fullSuite: false })
  })
})

describe('shard-files CLI', () => {
  it.each([
    ['push', 'all', true],
    ['merge_group', 39, true],
    ['merge_group', 1, false],
  ] as const)('reports backend completeness for %s with selection %s', (event, count, expected) => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'voucha-vitest-shards-'))
    copyPlanner(fixture.path)
    writeFileSync(
      join(fixture.path, 'vitest.config.mts'),
      "export default { test: { projects: [{ test: { name: 'backend-data-stores', include: ['backend/*.test.mts'] } }] } }",
    )
    mkdirSync(join(fixture.path, 'backend'))
    const suite = Array.from({ length: 40 }, (_, i) => `backend/${i}.test.mts`)
    for (const file of suite) writeFileSync(join(fixture.path, file), '')
    const output = join(fixture.path, 'github-output')
    execFileSync(process.execPath, ['ci/vitest/shard-files.mts', 'test-backend-unit', '1'], {
      cwd: fixture.path,
      env: {
        GITHUB_OUTPUT: output,
        GITHUB_EVENT_NAME: event,
        CI_TEST_SELECTION: count === 'all' ? undefined : encodeSelection(suite.slice(0, count)),
      },
    })
    expect(readFileSync(output, 'utf8').split('\n')).toContain(`full-suite=${expected}`)
  })

  it('sizes the matrix for the full suite and runs each file once when selected paths overlap', () => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), 'voucha-vitest-shards-'))
    const selected = ['web/a.test.ts', 'web/nested/web/a.test.ts']
    const suite = [...selected, 'web/b.test.ts', 'web/c.test.ts']
    copyPlanner(fixture.path)
    writeFileSync(
      join(fixture.path, 'vitest.config.mts'),
      "export default { test: { projects: [{ test: { name: 'web', include: ['web/**/*.test.ts'] } }] } }",
    )
    mkdirSync(join(fixture.path, 'web/nested/web'), { recursive: true })
    const log = join(fixture.path, 'executed')
    for (const file of suite) {
      writeFileSync(
        join(fixture.path, file),
        `import { appendFileSync } from 'node:fs'
        test('fixture', () => appendFileSync(${JSON.stringify(log)}, '${file}\\n'))`,
      )
    }
    const totals = join(fixture.path, 'totals')
    const selection = encodeSelection(selected)
    execFileSync(process.execPath, ['ci/vitest/shard-total.mts', 'test-web'], {
      cwd: fixture.path,
      env: { CI_TEST_SELECTION: selection, FILES_PER_SHARD_OVERRIDE: '2', GITHUB_OUTPUT: totals },
    })
    const total = Number(readFileSync(totals, 'utf8').slice('shard-total='.length))
    expect(total).toBe(2)
    const output = join(fixture.path, 'github-output')
    execFileSync(process.execPath, ['ci/vitest/shard-files.mts', 'test-web', String(total)], {
      cwd: fixture.path,
      env: { CI_TEST_SELECTION: selection, GITHUB_OUTPUT: output },
    })
    const lists = JSON.parse(readFileSync(output, 'utf8').slice('shard-files='.length)) as Record<
      string,
      string
    >
    for (let shard = 1; shard <= total; shard++) {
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
            CI_SHARD: `${shard}/${total}`,
          },
        },
      )
    }
    expect(readFileSync(log, 'utf8').trim().split('\n').toSorted()).toEqual(suite.toSorted())
  })

  it('assigns a planned web integration file before workspace dependencies are installed', () => {
    using checkout = mkdtempDisposableSync(join(tmpdir(), 'voucha-vitest-shards-'))
    copyPlanner(checkout.path)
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

describe('planJobShardFiles', () => {
  const budget = [
    'backend/api/route-member-budget.test.mts',
    'backend/api/v1/platform-stats/platform-stats.test.mts',
  ]
  const timings = Object.fromEntries([...budget, ...files].map(file => [file, 1]))

  it('reserves the first shard and gives every other file to exactly one other shard', () => {
    const plan = planJobShardFiles('test-backend-unit', [...budget, ...files], timings, 3)
    expect(plan.budgetShard).toBe(1)
    expect(Object.keys(plan.shardFiles)).toEqual(['2', '3'])
    expect(Object.values(plan.shardFiles).join(' ').split(' ').toSorted()).toEqual(files)
  })

  it('keeps the reservation when the other files fall back to --shard', () => {
    const plan = planJobShardFiles('test-backend-unit', [...budget, ...files], undefined, 3)
    expect(plan).toMatchObject({ budgetShard: 1, shardFiles: {} })
  })

  it('uses the only shard for a selection of budget files', () => {
    expect(planJobShardFiles('test-backend-unit', budget, timings, 1)).toEqual({
      budgetShard: 1,
      shardFiles: {},
    })
  })

  it.each([
    ['no budget file is selected', 'test-backend-unit', files],
    ['the job is not backend-unit', 'test-web', [...budget, ...files]],
  ])('reserves nothing when %s', (_case, job, selected) => {
    const plan = planJobShardFiles(job, selected, timings, 2)
    expect(plan.budgetShard).toBe(0)
    expect(Object.values(plan.shardFiles).join(' ').split(' ').toSorted()).toEqual(
      selected.toSorted(),
    )
  })

  it.each([
    ['other files have no shard', [...budget, ...files], 1],
    ['a shard would have no files', budget, 2],
  ])('rejects a matrix where %s', (_case, selected, total) => {
    expect(() => planJobShardFiles('test-backend-unit', selected, timings, total)).toThrow(
      /cannot hold the budget shard/,
    )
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
