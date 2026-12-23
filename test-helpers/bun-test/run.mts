#!/usr/bin/env -S bun --no-env-file
// Runs one Vitest project's test files under `bun test`, the way vitest.config.mts runs them:
//
//   bun --no-env-file test-helpers/bun-test/run.mts <project> [--junit <file>] [--coverage-dir <dir>] [file ...]
//
// The project's file list comes from `vitest list`, so includes and excludes stay defined once, in
// the Vitest config. Files given on the command line (the CI planner's selection) narrow it to the
// ones in this project. Only projects listed in `suites` run here; each moves over in its own PR.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'

type Suite = {
  // Vitest's `isolate: false` keeps one module registry per worker; `--no-isolate` is the same.
  isolate: boolean
  timeoutMs: number
}

const suites: Record<string, Suite> = {
  'backend-modules': { isolate: false, timeoutMs: 5_000 },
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

const listDir = mkdtempSync(join(tmpdir(), 'bun-test-list-'))
let projectFiles: string[]
try {
  const listFile = join(listDir, 'files.json')
  const list = spawnSync(
    'pnpm',
    ['exec', 'vitest', 'list', '--project', project, '--filesOnly', `--json=${listFile}`],
    { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] },
  )
  if (list.status !== 0) process.exit(list.status ?? 1)
  const entries = JSON.parse(readFileSync(listFile, 'utf8')) as { file: string }[]
  projectFiles = entries.map(({ file }) => relative(root, file))
} finally {
  rmSync(listDir, { recursive: true, force: true })
}

const wanted = new Set(selected.map(file => relative(root, resolve(file))))
const files = wanted.size ? projectFiles.filter(file => wanted.has(file)) : projectFiles
if (files.length === 0) {
  console.log(`No ${project} test files selected.`)
  process.exit(0)
}

// Compile the localization catalog once here; otherwise every parallel worker compiles its own.
await import('../../backend/test-helpers/localization-test-environment.mts')

const args = [
  // Bun loads .env on its own; Vitest doesn't, and its ENVIRONMENT=development changes behaviour.
  '--no-env-file',
  'test',
  '--preload',
  './test-helpers/bun-test/preload.mts',
  `--timeout=${suite.timeoutMs}`,
  ...(process.env.VITEST_MAX_WORKERS
    ? [`--parallel=${process.env.VITEST_MAX_WORKERS}`]
    : ['--parallel']),
  ...(suite.isolate ? [] : ['--no-isolate']),
  ...(values.junit ? ['--reporter=junit', `--reporter-outfile=${values.junit}`] : []),
  ...(values['coverage-dir']
    ? ['--coverage', '--coverage-reporter=lcov', `--coverage-dir=${values['coverage-dir']}`]
    : []),
  ...files.map(file => `./${file}`),
]
const run = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit', env: process.env })
process.exit(run.status ?? 1)
