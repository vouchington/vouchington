import { globSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { runWebChild } from './web-child.mts'
import createPlatformStatsCache, {
  platformStatsCacheUrls,
} from '../vitest.platform-stats-cache-container.mts'
import { backendBudgetTestFiles } from '../vitest-config/backend-data-projects.mts'

const root = resolve(import.meta.dirname, '../..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { junit: { type: 'string' } },
})
const file = relative(root, resolve(positionals[0] ?? '.'))
if (positionals.length !== 1 || !globSync(backendBudgetTestFiles, { cwd: root }).includes(file)) {
  throw new Error('Expected exactly one backend-platform-stats-cache test file')
}

// This diagnostic runs one explicitly assigned file, so no two workers can share its cache.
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

const junit = values.junit ?? process.env.VITEST_JUNIT_OUTPUT_FILE
const args = [
  'test-helpers/bun-test/run-with-aws-emulator.mts',
  'aws-gcs',
  'bun',
  '--no-env-file',
  'test',
  '--isolate',
  `--timeout=${test.testTimeout}`,
  '--preload',
  './test-helpers/bun-test/preload.mts',
  ...test.setupFiles.flatMap(path => ['--preload', path]),
  ...(process.env.GITHUB_EVENT_NAME === 'pull_request' ? ['--randomize'] : []),
  ...(junit ? ['--reporter=junit', `--reporter-outfile=${junit}`] : []),
  `./${file}`,
]
const env: NodeJS.ProcessEnv = {}
Object.assign(process.env, test.env)
const result = await runWebChild(process.execPath, args, {
  cwd: root,
  env,
  setup: async () => {
    await import('./register-backend-aliases.mts')
    const stores = await import('../vitest.setup.data-stores.mts')
    try {
      await stores.setup()
      const cache = await createPlatformStatsCache()
      Object.assign(env, process.env, platformStatsCacheUrls(cache.url), {
        BUN_TEST_PROJECT_ALIASES: '[]',
      })
      return async () => {
        try {
          cache.close()
        } finally {
          await stores.teardown()
        }
      }
    } catch (err) {
      await stores.teardown()
      throw err
    }
  },
})
process.exitCode = result.status
