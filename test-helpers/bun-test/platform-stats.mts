import { globSync, mkdirSync, mkdtempSync, statSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, relative, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { runWebChild } from './web-child.mts'
import { runPlatformStats } from './platform-stats-setup.mts'
import createPlatformStatsCache from '../vitest.platform-stats-cache-container.mts'
import { jobPlatformStatsCache } from './platform-stats-job-cache.mts'
import { backendBudgetTestFiles } from '../vitest-config/backend-data-projects.mts'

const root = resolve(import.meta.dirname, '../..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    junit: { type: 'string' },
    batch: { type: 'string' },
    workers: { type: 'string' },
    coverage: { type: 'boolean' },
    list: { type: 'boolean' },
  },
})
const files = globSync(backendBudgetTestFiles, { cwd: root }).toSorted()
if (!files.length) throw new Error('No platform-stats budget files found')
if (values.list) {
  if (positionals.length || Object.keys(values).length !== 1) throw new Error('Use --list alone')
  console.log(files.join('\n'))
  process.exit(0)
}
const file = relative(root, resolve(positionals[0] ?? '.'))
const reports = values.batch && resolve(values.batch)
const workers = Number(values.workers ?? 1)
if (!Number.isInteger(workers) || workers < 1 || workers > 3)
  throw new Error('Expected 1–3 platform-stats workers')
const jobCacheUrl = process.env.PLATFORM_STATS_VALKEY_URL
if (jobCacheUrl && workers !== 1) throw new Error('The job cache serves one worker')
if (reports) {
  if (positionals.length || values.junit !== undefined)
    throw new Error('Batch mode runs every budget file and writes per-file JUnit reports')
} else if (
  positionals.length !== 1 ||
  !files.includes(file) ||
  values.batch !== undefined ||
  values.workers !== undefined ||
  values.coverage
) {
  throw new Error('Expected exactly one backend-platform-stats-cache test file')
}

const { default: config } = await import('../../vitest.config.mts')
const project = config.test?.projects?.find(
  entry =>
    typeof entry === 'object' &&
    'test' in entry &&
    entry.test?.name === 'backend-platform-stats-cache',
)
const test = project && typeof project === 'object' && 'test' in project ? project.test : undefined
if (
  !test?.isolate ||
  test.runner !== './test-helpers/vitest.runner.platform-stats-cache.mts' ||
  !isDeepStrictEqual(test.include, backendBudgetTestFiles) ||
  !isDeepStrictEqual(test.globalSetup, [
    './test-helpers/vitest.setup.data-stores.mts',
    './backend/test-helpers/vitest.setup.aws-emulator-server.mts',
    './backend/test-helpers/vitest.setup.gcs-emulator-server.mts',
  ]) ||
  !Array.isArray(test.setupFiles) ||
  !test.setupFiles.includes('./test-helpers/vitest.setup.shared-db-scope-guard.mts') ||
  !test.setupFiles.includes('./backend/test-helpers/vitest.setup.aws-emulator.mts') ||
  test.env?.PG_TEST_STATEMENT_TIMEOUT_MS !== '2000' ||
  test.testTimeout !== 5000 ||
  test.hookTimeout !== 5000
)
  throw new Error('Unsupported platform-stats setup in vitest.config.mts')

const args = [
  '--no-env-file',
  'test',
  '--isolate',
  `--timeout=${test.testTimeout}`,
  '--preload',
  './test-helpers/bun-test/preload.mts',
  ...test.setupFiles.flatMap(path => ['--preload', path]),
  ...(process.env.GITHUB_EVENT_NAME === 'pull_request' ? ['--randomize'] : []),
]
Object.assign(process.env, test.env)
await import('./register-backend-aliases.mts')
const stores = await import('../vitest.setup.data-stores.mts')
const { setupServices } = await import('./run-with-aws-emulator.mts')
if (reports) mkdirSync(reports)
process.exitCode = await runPlatformStats(
  reports ? files : [file],
  workers,
  stores,
  () => setupServices('aws-gcs'),
  jobCacheUrl ? jobPlatformStatsCache(jobCacheUrl) : createPlatformStatsCache,
  async (path, env) => {
    const directory = reports && resolve(reports, basename(path))
    if (directory) mkdirSync(directory)
    const junit = directory
      ? resolve(directory, 'report.junit.xml')
      : (values.junit ?? process.env.VITEST_JUNIT_OUTPUT_FILE)
    const history = mkdtempSync(resolve(tmpdir(), 'bun-platform-stats-'))
    try {
      const result = await runWebChild(
        'bun',
        [
          ...args,
          ...(junit ? ['--reporter=junit', `--reporter-outfile=${junit}`] : []),
          ...(values.coverage
            ? ['--coverage', '--coverage-reporter=lcov', `--coverage-dir=${directory}`]
            : []),
          `./${path}`,
        ],
        { cwd: root, env: { ...env, BUN_TEST_FORK_LEAK_DIR: history } },
      )
      if (directory && !result.status) {
        for (const report of ['report.junit.xml', ...(values.coverage ? ['lcov.info'] : [])]) {
          if (!statSync(resolve(directory, report)).size)
            throw new Error(`Empty ${report} for ${path}`)
        }
      }
      return result.status
    } finally {
      rmSync(history, { recursive: true, force: true })
    }
  },
)
