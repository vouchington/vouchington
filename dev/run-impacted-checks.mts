import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

// Pre-push runner: checks that take the changed files as arguments, so cost scales with the diff,
// plus two whole-repository checks: the no-mistakes rules in STATIC_RULES, which take about 7 seconds
// together, and the Storybook story check, which takes about a second and runs only when a component
// or story changed. Other whole-repository scans (the remaining no-mistakes rules, knip, jscpd,
// depcruise, full lint), test suites and database-backed rules are outside this runner. The lint
// command and its file globs mirror `bun-lint-type-aware` in .no-mistakes/checks/default.yml
// (`fileArgs: append`).
// Exit codes: 0 passed or nothing to check, 1 a check failed, 2 the runner could not run.
const LINTABLE = /\.(?:ts|tsx|mts|cts)$/
const STORY_COVERED = /^web\/(?:components|storybook)\//
const STORY_COVERAGE = resolve(
  import.meta.dirname,
  '../.github/workflows/static-code-analysis-story-coverage.sh',
)
const CHUNK = 500
const STATIC_RULES = [
  'complexity',
  'playwright-coverage',
  'playwright-unique-test-ids',
  'require-storybook-stories',
]

function git(args: string[]): string {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`)
  return result.stdout
}

function changedPaths(diffFilter: string[]): string[] {
  const base = git(['merge-base', 'origin/main', 'HEAD']).trim()
  const lists = [
    git(['diff', '--no-renames', ...diffFilter, '--name-only', '-z', base, '--']),
    git(['ls-files', '--others', '--exclude-standard', '-z']),
  ]
  return [...new Set(lists.flatMap(list => list.split('\0').filter(Boolean)))].toSorted()
}

function runChunked(name: string, command: string[], files: string[]): boolean {
  if (files.length === 0) return true
  const started = performance.now()
  for (let index = 0; index < files.length; index += CHUNK) {
    const result = spawnSync('pnpm', ['exec', ...command, ...files.slice(index, index + CHUNK)], {
      stdio: 'inherit',
    })
    if (result.status !== 0) {
      process.stderr.write(`FAILED ${name}\n`)
      return false
    }
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  process.stdout.write(`ok ${name}: ${String(files.length)} files, ${seconds}s\n`)
  return true
}

// no-mistakes exits 1 for findings. Any other failure (75 lock busy, 124 timeout) says nothing about
// the code, so it must not block a push; CI runs the same rules.
function runStaticRules(): boolean {
  const args = ['exec', 'no-mistakes', '--timeout', '30', '--lock-timeout', '10', 'check']
  const only = STATIC_RULES.flatMap(rule => ['--only', rule])
  const { status } = spawnSync('pnpm', [...args, ...only], { stdio: 'inherit' })
  if (status === 1) {
    process.stderr.write('FAILED no-mistakes static rules\n')
    return false
  }
  if (status !== 0) {
    process.stderr.write('Advisory: no-mistakes static rules did not finish. CI enforces them.\n')
  }
  return true
}

function runStoryCoverage(): boolean {
  // Deleted files count: removing a story leaves its component without one.
  if (!changedPaths([]).some(path => STORY_COVERED.test(path))) return true
  const started = performance.now()
  if (spawnSync('bash', [STORY_COVERAGE], { stdio: 'inherit' }).status !== 0) {
    process.stderr.write('FAILED Storybook story coverage\n')
    return false
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1)
  process.stdout.write(`ok Storybook story coverage: ${seconds}s\n`)
  return true
}

function main(): number {
  const paths = changedPaths(['--diff-filter=d'])
  const results = [
    runChunked(
      'bun lint --type-aware',
      [
        'bun',
        'lint',
        '--no-script',
        '--type-aware',
        '--max-warnings=0',
        '--no-error-on-unmatched-pattern',
      ],
      paths.filter(path => LINTABLE.test(path)),
    ),
    runChunked(
      'bun fmt --check',
      ['bun', 'fmt', '--check', '--no-error-on-unmatched-pattern'],
      paths,
    ),
    !paths.some(path => LINTABLE.test(path)) || runStaticRules(),
    runStoryCoverage(),
  ]
  return results.every(Boolean) ? 0 : 1
}

try {
  process.exitCode = main()
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : String(err)}\n`)
  process.exitCode = 2
}
