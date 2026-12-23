#!/usr/bin/env -S bun --no-env-file
// Runs one Vitest project's test files under `bun test`, the way vitest.config.mts runs them:
//
//   bun --no-env-file test-helpers/bun-test/run.mts <project> [--junit <file>] [--coverage-dir <dir>] [file ...]
//
// The project's include and exclude globs come from vitest.config.mts, so they stay defined once. Files given on the command line (the CI planner's selection) narrow it to the
// ones in this project. Only projects listed in `suites` run here; each moves over in its own PR.
import { spawnSync } from 'node:child_process'
import { relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

type Suite = {
  // Vitest's `isolate: false` keeps one module registry per worker; `--no-isolate` is the same.
  isolate: boolean
  timeoutMs: number
}

const suites: Record<string, Suite> = {
  'backend-modules': { isolate: false, timeoutMs: 5_000 },
  'ts-shared': { isolate: false, timeoutMs: 5_000 },
  'backend-email-templates': { isolate: false, timeoutMs: 5_000 },
  'backend-contract-artifacts': { isolate: false, timeoutMs: 5_000 },
  'backend-test-helpers': { isolate: false, timeoutMs: 5_000 },
  'git-hooks': { isolate: true, timeoutMs: 5_000 },
  'i18n-extract-codemod': { isolate: true, timeoutMs: 5_000 },
  'static-analysis-tools': { isolate: true, timeoutMs: 5_000 },
  'docker-deploy': { isolate: true, timeoutMs: 5_000 },
  'playwright-helpers': { isolate: true, timeoutMs: 5_000 },
  'github-actions': { isolate: true, timeoutMs: 5_000 },
  'ci-tools': { isolate: true, timeoutMs: 5_000 },
  'dev-tools': { isolate: true, timeoutMs: 5_000 },
  'i18n-route-bounds': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker-mocks': { isolate: true, timeoutMs: 5_000 },
  'cloudflare-worker': { isolate: false, timeoutMs: 5_000 },
  'lambdas-mocks': { isolate: true, timeoutMs: 5_000 },
}

const root = resolve(import.meta.dirname, '../..')
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { junit: { type: 'string' }, 'coverage-dir': { type: 'string' } },
})
const [project, ...selected] = positionals
const suite = project ? suites[project] : undefined
if (!project || !suite) {
  console.error(`Usage: run.mts <${Object.keys(suites).join('|')}> [--junit <file>] [file ...]`)
  process.exit(2)
}

// Match the project's include and exclude globs from vitest.config.mts directly: spawning
// `vitest list` costs ~2 s per run, more than a small suite's tests. Importing the config also
// compiles the localization catalog once and exports its path, so parallel workers reuse it.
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
const { default: config } = (await import('../../vitest.config.mts')) as {
  default: { test?: { projects?: (string | { test?: ProjectTest })[] } }
}
const projectTest = config.test?.projects
  ?.map(entry => (typeof entry === 'string' ? undefined : entry.test))
  .find(test => test?.name === project)
if (!projectTest?.include || projectTest.dir || projectTest.globalSetup) {
  // bun test has no globalSetup/provide(); a project that uses them needs its own design first.
  console.error(
    `${project}: no include list, or a dir or globalSetup run.mts does not handle, in vitest.config.mts`,
  )
  process.exit(2)
}
// The project's setupFiles run as preloads after the shared one, in the config's order. The
// root setupFiles (the fake-timer guard) are already in preload.mts.
const setupFiles = (projectTest.setupFiles ?? []).map(
  file => `./${relative(root, resolve(root, file))}`,
)
const environment = projectTest.environment ?? 'node'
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
  (process.env.VITEST_COVERAGE_ENABLED === 'true' ? 'coverage' : undefined)

const args = [
  // Bun loads .env on its own; Vitest doesn't, and its ENVIRONMENT=development changes behaviour.
  '--no-env-file',
  'test',
  '--preload',
  './test-helpers/bun-test/preload.mts',
  ...setupFiles.flatMap(file => ['--preload', file]),
  ...(environment === 'node' ? [] : [`--environment=${environment}`]),
  `--timeout=${suite.timeoutMs}`,
  ...(process.env.VITEST_MAX_WORKERS
    ? [`--parallel=${process.env.VITEST_MAX_WORKERS}`]
    : ['--parallel']),
  ...(suite.isolate ? [] : ['--no-isolate']),
  ...(junit ? ['--reporter=junit', `--reporter-outfile=${junit}`] : []),
  ...(coverageDir
    ? ['--coverage', '--coverage-reporter=lcov', `--coverage-dir=${coverageDir}`]
    : []),
  ...files.map(file => `./${file}`),
]
// The project's `test.env`, which Vitest sets in every worker.
const env = { ...process.env, ...projectTest.env }
const run = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env })
process.exit(run.status ?? 1)
