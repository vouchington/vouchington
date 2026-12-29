#!/usr/bin/env -S bun --no-env-file
// Run one registered suite under bun test. The CI planner's file selection can only narrow
// the project's include and exclude globs from vitest.config.mts.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { nodeSetup, suites } from './suites.mts'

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
  runner?: string
  browser?: unknown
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
// Reject drift before file selection. Preloads cannot replace arbitrary custom runners.
const setup = nodeSetup(project, suite)
if (projectTest?.runner !== setup?.runner || projectTest?.browser !== undefined) {
  console.error(`${project}: unsupported Vitest runner or browser in vitest.config.mts`)
  process.exit(2)
}
if (
  !projectTest?.include ||
  projectTest.dir ||
  !isDeepStrictEqual(projectTest.globalSetup, setup?.globalSetup)
) {
  console.error(`${project}: unsupported include, dir or globalSetup in vitest.config.mts`)
  process.exit(2)
}
// Preload the project's setupFiles in order after the shared fake-timer guard.
const setupFiles = (projectTest.setupFiles ?? []).map(
  file => `./${relative(root, resolve(root, file))}`,
)
// The application and worker preloads bind the PostgreSQL exports on import.
if (
  project === 'backend-migration-initializers' &&
  setupFiles[0] !== './backend/test-helpers/vitest.setup.migration-initializers.mts'
) {
  throw new Error(`${project}: migration mock must be the first project preload`)
}
for (const required of setup?.requiredPreloads ?? []) {
  if (!setupFiles.includes(required)) throw new Error(`${project}: missing preload ${required}`)
}
if (project === 'backend-aws') {
  const workers = setupFiles.indexOf('./test-helpers/vitest.setup.glide-mq-workers.mts')
  const drain = setupFiles.indexOf('./test-helpers/vitest.setup.fork-leak-detection.mts')
  if (
    !suite.isolate ||
    drain <= workers ||
    setupFiles.includes('./backend/test-helpers/vitest.setup.aws-emulator.mts')
  )
    throw new Error(
      'Expected isolated S3 presigning with queue drain after worker setup and no AWS emulator',
    )
  // Bun calls preload afterAll hooks in reverse. Drain the queues before closing stores.
  setupFiles.splice(workers, 0, './test-helpers/bun-test/store-cleanup.mts')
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

const maxWorkers = suite.maxWorkers ?? process.env.VITEST_MAX_WORKERS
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
  ...(maxWorkers ? [`--parallel=${maxWorkers}`] : ['--parallel']),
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
let run: { status: number | null }
if (setup) {
  const { runWebChild } = await import('./web-child.mts')
  run = await runWebChild('node', [...setup.command, process.execPath, ...args], options)
} else {
  run = spawnSync(process.execPath, args, options)
}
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
