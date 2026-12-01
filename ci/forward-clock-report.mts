import { execFile as execFileCallback } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { ghSpawnEnv } from 'vouchington-tooling/gh-cli'

const execFile = promisify(execFileCallback)

export const TRACKING_ISSUE_TITLE = 'Forward-clock CI run found test time bombs'
const TRACKING_LABEL = 'testing'

export type RunFailures = { label: string; tests: string[] }

function decodeXml(value: string): string {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

/** Names of the failed or errored testcases in one Vitest JUnit report, as `file > test name`. */
export function failedTestNames(junitXml: string): string[] {
  const names: string[] = []
  for (const match of junitXml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gu)) {
    if (!/<(?:failure|error)\b/u.test(match[2] ?? '')) continue
    const attributes = match[1] ?? ''
    const classname = /\bclassname="([^"]*)"/u.exec(attributes)?.[1] ?? ''
    const name = /\bname="([^"]*)"/u.exec(attributes)?.[1] ?? ''
    names.push(decodeXml(classname === '' ? name : `${classname} > ${name}`))
  }
  return names
}

export function trackingIssueBody(
  failures: readonly RunFailures[],
  runUrl: string,
  generatedAt: string,
): string {
  const sections = failures.map(({ label, tests }) => {
    const lines =
      tests.length === 0
        ? '- The job failed without a failed test in its report; see the run log.'
        : tests.map(test => `- \`${test}\``).join('\n')
    return `### ${label}\n\n${lines}`
  })
  return [
    'The scheduled forward-clock run (`.github/workflows/forward-clock.yml`) shifted the test process clock and the Postgres clock ahead, and these tests failed.',
    'Each is a time bomb that will break every PR on its date. Fix it by deriving dates from the controlled clock or using relative expiries, never by moving a pinned date forward.',
    '',
    ...sections,
    '',
    `Run: ${runUrl}`,
    `Updated: ${generatedAt}`,
  ].join('\n')
}

/** Groups failures by the artifact directory (one per matrix entry) that holds each report. */
export function collectFailures(root: string): RunFailures[] {
  const failures: RunFailures[] = []
  // No suites job uploaded a report (none started, or the download failed): the job result decides.
  if (!existsSync(root)) return failures
  const files: string[] = []
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.junit.xml')) {
      files.push(join(entry.parentPath, entry.name))
    }
  }
  for (const file of files.toSorted()) {
    const tests = failedTestNames(readFileSync(file, 'utf8'))
    const label = file.slice(root.length + 1).split('/')[0] ?? file
    if (tests.length > 0) failures.push({ label, tests })
  }
  return failures
}

/** Matrix entries whose report directory is absent: the shard died early or its artifact was not listed. */
export function missingReports(root: string, expected: readonly string[]): RunFailures[] {
  const present = existsSync(root) ? new Set(readdirSync(root)) : new Set<string>()
  const missing: RunFailures[] = []
  for (const name of expected) {
    const label = `forward-clock-junit-${name}`
    if (!present.has(label)) missing.push({ label, tests: [] })
  }
  return missing
}

async function gh(args: string[]): Promise<string> {
  const { stdout } = await execFile('gh', args, { env: ghSpawnEnv(), maxBuffer: 16 * 1024 * 1024 })
  return stdout
}

async function openTrackingIssue(repository: string): Promise<number | undefined> {
  const out = await gh([
    'api',
    `repos/${repository}/issues`,
    '--method',
    'GET',
    '-f',
    'state=open',
    '-f',
    `labels=${TRACKING_LABEL}`,
    '-f',
    'per_page=100',
    '--paginate',
    '--jq',
    `.[] | select(.pull_request == null and .title == "${TRACKING_ISSUE_TITLE}") | .number`,
  ])
  const first = out.split('\n').find(line => line !== '')
  return first === undefined ? undefined : Number(first)
}

/** Opens or updates the one tracking issue on failure, and closes it once a run is clean. */
export async function reportForwardClock({
  repository,
  reportsRoot,
  jobFailed,
  runUrl,
  expectedReports = [],
}: {
  repository: string
  reportsRoot: string
  jobFailed: boolean
  runUrl: string
  expectedReports?: readonly string[]
}): Promise<void> {
  const failures = collectFailures(reportsRoot)
  if (jobFailed) failures.push(...missingReports(reportsRoot, expectedReports))
  const existing = await openTrackingIssue(repository)
  const issues = `repos/${repository}/issues`
  if (failures.length === 0 && !jobFailed) {
    if (existing === undefined) return
    await gh([
      'api',
      '--method',
      'POST',
      `${issues}/${existing}/comments`,
      '-f',
      `body=The latest forward-clock run passed: ${runUrl}`,
    ])
    await gh([
      'api',
      '--method',
      'PATCH',
      `${issues}/${existing}`,
      '-f',
      'state=closed',
      '-f',
      'state_reason=completed',
    ])
    return
  }
  const body = trackingIssueBody(
    failures.length === 0 ? [{ label: 'forward-clock run', tests: [] }] : failures,
    runUrl,
    new Date().toISOString(),
  )
  if (existing === undefined) {
    await gh([
      'api',
      '--method',
      'POST',
      issues,
      '-f',
      `title=${TRACKING_ISSUE_TITLE}`,
      '-f',
      `body=${body}`,
      '-f',
      `labels[]=${TRACKING_LABEL}`,
    ])
  } else {
    await gh(['api', '--method', 'PATCH', `${issues}/${existing}`, '-f', `body=${body}`])
  }
}

if (import.meta.main) {
  const repository = process.env['GITHUB_REPOSITORY']
  const reportsRoot = process.env['REPORTS_ROOT']
  const runUrl = process.env['RUN_URL']
  if (!repository || !reportsRoot || !runUrl) {
    throw new Error('GITHUB_REPOSITORY, REPORTS_ROOT and RUN_URL are required')
  }
  await reportForwardClock({
    repository,
    reportsRoot,
    jobFailed: process.env['SUITES_RESULT'] !== 'success',
    runUrl,
    expectedReports: (
      JSON.parse(process.env['MATRIX'] ?? '{"include":[]}') as { include: { name: string }[] }
    ).include.map(entry => entry.name),
  })
}
