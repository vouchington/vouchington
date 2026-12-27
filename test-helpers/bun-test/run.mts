#!/usr/bin/env -S bun --no-env-file
// Run one registered suite under bun test. The CI planner's file selection can only narrow
// the project's include and exclude globs from vitest.config.mts.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

type Suite = {
  // Vitest's `isolate: false` keeps one module registry per worker; `--no-isolate` is the same.
  isolate: boolean
  timeoutMs: number
  bail?: number
  awsEmulator?: boolean
  // Resolve the `browser` exports of packages. Always on when the project's environment is a DOM.
  browserExports?: boolean
}

const suites: Record<string, Suite> = {
  'backend-modules': { isolate: false, timeoutMs: 5_000 },
  'backend-script-units': { isolate: true, timeoutMs: 5_000, bail: 3 },
  'backend/services/analytics': { isolate: true, timeoutMs: 5_000 },
  'backend/data-stores/analytics': { isolate: true, timeoutMs: 5_000, bail: 3, awsEmulator: true },
  'backend-postgres-schema': { isolate: true, timeoutMs: 5_000, bail: 3 },
  'ts-shared': { isolate: false, timeoutMs: 5_000 },
  'backend-email-templates': { isolate: false, timeoutMs: 5_000 },
  'backend-contract-artifacts': { isolate: false, timeoutMs: 5_000 },
  'backend-test-helpers': { isolate: false, timeoutMs: 5_000 },
  'git-hooks': { isolate: true, timeoutMs: 5_000 },
  'i18n-extract-codemod': { isolate: true, timeoutMs: 5_000 },
  'static-analysis-tools': { isolate: true, timeoutMs: 5_000 },
  'static-analysis-ast-grep': { isolate: true, timeoutMs: 5_000 },
  'docker-deploy': { isolate: true, timeoutMs: 5_000 },
  'playwright-helpers': { isolate: true, timeoutMs: 5_000 },
  'github-actions': { isolate: true, timeoutMs: 5_000 },
  'ci-tools': { isolate: true, timeoutMs: 5_000 },
  'dev-tools': { isolate: true, timeoutMs: 5_000 },
  'i18n-route-bounds': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker-mocks': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker': { isolate: false, timeoutMs: 5_000 },
  lambdas: { isolate: false, timeoutMs: 5_000, bail: 3, awsEmulator: true },
  'lambdas-mocks': { isolate: true, timeoutMs: 5_000 },
  web: { isolate: true, timeoutMs: 5_000 },
  // A Node project whose files render client components, some under a per-file jsdom comment.
  'web-storybook': { isolate: true, timeoutMs: 5_000, browserExports: true },
}

const root = resolve(import.meta.dirname, '../..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  // --shard N/M comes from ci/test-plan/vitest-args.sh when a job has no shard file list.
  options: {
    junit: { type: 'string' },
    bail: { type: 'string' },
    coverage: { type: 'boolean' },
    'coverage-dir': { type: 'string' },
    shard: { type: 'string' },
  },
})
const [project, ...selected] = positionals
const suite = project ? suites[project] : undefined
if (!project || !suite) {
  console.error(
    `Usage: run.mts <${Object.keys(suites).join('|')}> [--junit <file>] [--bail <count>] [--coverage] [--coverage-dir <dir>] [--shard N/M] [file ...]`,
  )
  process.exit(2)
}

// Reading Vitest globs here avoids a second config load and shares the compiled catalog.
type BunGlob = {
  match(path: string): boolean
  scan(options: { cwd: string; dot: boolean }): AsyncIterable<string>
}
const { Glob } = (globalThis as unknown as { Bun: { Glob: new (pattern: string) => BunGlob } }).Bun
type ProjectTest = {
  name?: string
  include?: string[]
  exclude?: string[]
  dir?: string
  setupFiles?: string[]
  globalSetup?: string | string[]
  environment?: string
  env?: Record<string, string>
}
type AliasEntry = { find: string | RegExp; replacement: string }
type ProjectEntry = {
  test?: ProjectTest
  resolve?: { alias?: Record<string, string> | AliasEntry[] }
}
const { default: config } = (await import('../../vitest.config.mts')) as {
  default: { test?: { projects?: (string | ProjectEntry)[] } }
}
const projectEntry = config.test?.projects?.find(
  (entry): entry is ProjectEntry => typeof entry !== 'string' && entry.test?.name === project,
)
const projectTest = projectEntry?.test
// The Node wrapper runs this exact global setup. Reject any unhandled change in either direction.
const awsSetup = './backend/test-helpers/vitest.setup.aws-emulator-server.mts'
const globalSetup = suite.awsEmulator ? awsSetup : undefined
if (!projectTest?.include || projectTest.dir || projectTest.globalSetup !== globalSetup) {
  console.error(`${project}: unsupported include, dir or globalSetup in vitest.config.mts`)
  process.exit(2)
}
// Preload the project's setupFiles in order after the shared fake-timer guard.
const setupFiles = (projectTest.setupFiles ?? []).map(
  file => `./${relative(root, resolve(root, file))}`,
)
if (globalSetup && !setupFiles.includes('./backend/test-helpers/vitest.setup.aws-emulator.mts')) {
  throw new Error('AWS Emulator projects must install the worker endpoint and credentials')
}
const environment = projectTest.environment ?? 'node'
// Pass Vite prefixes and serialized regular expressions to the shared preload.
const aliasConfig = projectEntry?.resolve?.alias ?? []
const projectAliases = (
  Array.isArray(aliasConfig)
    ? aliasConfig
    : Object.entries(aliasConfig).map(([find, replacement]) => ({ find, replacement }))
).map(({ find, replacement }) =>
  typeof find === 'string'
    ? { prefix: find, replacement }
    : { source: find.source, flags: find.flags, replacement },
)
const excludes = (projectTest.exclude ?? []).map(pattern => new Glob(pattern))
const found = new Set<string>()
for (const pattern of projectTest.include) {
  for await (const file of new Glob(pattern).scan({ cwd: root, dot: true })) {
    if (!excludes.some(exclude => exclude.match(file))) found.add(file)
  }
}
const projectFiles = [...found].toSorted()

const wanted = new Set(selected.map(file => relative(root, resolve(file))))
const files = wanted.size ? projectFiles.filter(file => wanted.has(file)) : projectFiles
if (files.length === 0) {
  console.log(`No ${project} test files selected.`)
  process.exit(0)
}

// The same env contract as the Vitest steps (ci/vitest-reporter-policy.mts and
// ci/vitest-project-command-policy.mts read these names); flags override them.
const junit = values.junit ?? process.env.VITEST_JUNIT_OUTPUT_FILE
const coverageDir =
  values['coverage-dir'] ??
  (values.coverage || process.env.VITEST_COVERAGE_ENABLED === 'true' ? 'coverage' : undefined)

const args = [
  // Bun loads .env on its own; Vitest doesn't, and its ENVIRONMENT=development changes behaviour.
  '--no-env-file',
  'test',
  '--preload',
  './test-helpers/bun-test/preload.mts',
  ...setupFiles.flatMap(file => ['--preload', file]),
  ...(environment === 'node' ? [] : [`--environment=${environment}`]),
  // Vitest resolves a DOM environment's packages with the browser condition; Bun would pick
  // `bun` exports (such as @sentry/nextjs's, which needs the uninstalled @sentry/bun).
  ...(environment !== 'node' || suite.browserExports ? ['--conditions=browser'] : []),
  `--timeout=${suite.timeoutMs}`,
  ...(suite.bail ? [`--bail=${suite.bail}`] : []),
  ...(process.env.VITEST_MAX_WORKERS
    ? [`--parallel=${process.env.VITEST_MAX_WORKERS}`]
    : ['--parallel']),
  ...(suite.isolate ? [] : ['--no-isolate']),
  ...(values.bail ? [`--bail=${values.bail}`] : []),
  ...(values.shard ? [`--shard=${values.shard}`] : []),
  ...(junit ? ['--reporter=junit', `--reporter-outfile=${junit}`] : []),
  ...(coverageDir
    ? ['--coverage', '--coverage-reporter=lcov', `--coverage-dir=${coverageDir}`]
    : []),
  ...files.map(file => `./${file}`),
]
const env = {
  ...process.env,
  ...projectTest.env,
  BUN_TEST_PROJECT_ALIASES: JSON.stringify(projectAliases),
}
const options = { cwd: root, stdio: 'inherit', env } as const
const wrapper = 'test-helpers/bun-test/run-with-aws-emulator.mts'
const run = globalSetup
  ? spawnSync('node', [wrapper, process.execPath, ...args], options)
  : spawnSync(process.execPath, args, options)
// Bun reports every file a test loads, even a temporary one outside the repository. The coverage
// check rejects a whole report that names a path outside its root, so drop those records.
const lcovFile = coverageDir ? resolve(root, coverageDir, 'lcov.info') : undefined
if (lcovFile && existsSync(lcovFile)) {
  const records = readFileSync(lcovFile, 'utf8').split(/(?<=^end_of_record\n)/m)
  writeFileSync(lcovFile, records.filter(record => !/^SF:(?:\.\.\/|\/)/m.test(record)).join(''))
}
// VitestNoSkipsReporter rejects a green CI run with skipped tests. Bun exits zero
// in that case, so require the same result from its JUnit summary.
if (run.status === 0 && junit && process.env.VITEST_CI_REPORTERS === 'run') {
  const summary = readFileSync(resolve(root, junit), 'utf8')
    .split('\n')
    .find(line => line.startsWith('<testsuites '))
  if (!summary?.includes(' skipped="0"')) {
    throw new Error(
      `Expected zero skipped tests in ${junit}. Received ${summary ?? 'no JUnit summary'}`,
    )
  }
}
process.exit(run.status ?? 1)
