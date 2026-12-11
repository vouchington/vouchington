import { appendFileSync, readFileSync } from 'node:fs'
import { parse as parseYaml } from 'yaml'

function attribute(tag: string, name: string): string | undefined {
  const raw = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]
  return raw
    ?.replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

/** A test above this share of its timeout passes only while the runner is healthy. */
export const TEST_HEADROOM_FRACTION = 0.5
/** A step above this share of its `timeout-minutes` is one slow runner away from being killed. */
export const STEP_HEADROOM_FRACTION = 0.8

export type Warning = { kind: 'test' | 'step'; name: string; seconds: number; limitSeconds: number }

/**
 * Tests in a JUnit report that took more than TEST_HEADROOM_FRACTION of `timeoutSeconds`. Every
 * test in a suite shares the configured timeout because per-test overrides are banned, so the
 * limit is one value per report, not read per test.
 */
export function slowTests(junitXml: string, timeoutSeconds: number): Warning[] {
  const slowest = new Map<string, number>()
  for (const [, tag = ''] of junitXml.matchAll(/<testcase\b([^>]*)>/g)) {
    const seconds = Number(attribute(tag, 'time'))
    const name = [attribute(tag, 'classname'), attribute(tag, 'name')].filter(Boolean).join(' > ')
    if (name && Number.isFinite(seconds)) {
      slowest.set(name, Math.max(seconds, slowest.get(name) ?? 0))
    }
  }
  const warnings: Warning[] = []
  for (const [name, seconds] of slowest) {
    if (seconds > timeoutSeconds * TEST_HEADROOM_FRACTION) {
      warnings.push({ kind: 'test', name, seconds, limitSeconds: timeoutSeconds })
    }
  }
  return warnings.toSorted((a, b) => b.seconds - a.seconds)
}

type WorkflowStep = { name?: string; uses?: string; run?: string; 'timeout-minutes'?: number }

/** The Actions API names a step as written, or "Run <uses>" or "Run <first script line>". */
function apiStepName(step: WorkflowStep): string | undefined {
  if (step.name) return step.name
  if (step.uses) return `Run ${step.uses}`
  const firstLine = step.run?.trim().split('\n')[0]
  return firstLine ? `Run ${firstLine}` : undefined
}

export type StepLimit = { pattern: RegExp; limitSeconds: number }

/** The `timeout-minutes` of each step of one job; `${{ }}` in a name matches any text. */
export function stepLimits(workflowYaml: string, jobId: string): StepLimit[] {
  const workflow = parseYaml(workflowYaml) as { jobs?: Record<string, { steps?: WorkflowStep[] }> }
  const limits: StepLimit[] = []
  for (const step of workflow.jobs?.[jobId]?.steps ?? []) {
    const minutes = step['timeout-minutes']
    const name = apiStepName(step)
    if (typeof minutes !== 'number' || !name) continue
    const source = name
      .split(/\$\{\{.*?\}\}/)
      .map(part => part.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')
    limits.push({ pattern: new RegExp(`^${source}$`), limitSeconds: minutes * 60 })
  }
  return limits
}

export type ApiStep = { name: string; started_at?: string | null; completed_at?: string | null }

/** Completed steps that ran longer than STEP_HEADROOM_FRACTION of their `timeout-minutes`. */
export function slowSteps(steps: readonly ApiStep[], limits: readonly StepLimit[]): Warning[] {
  const warnings: Warning[] = []
  for (const step of steps) {
    if (!step.started_at || !step.completed_at) continue
    const limit = limits.find(({ pattern }) => pattern.test(step.name))
    if (!limit) continue
    const seconds = (Date.parse(step.completed_at) - Date.parse(step.started_at)) / 1000
    if (seconds > limit.limitSeconds * STEP_HEADROOM_FRACTION) {
      warnings.push({ kind: 'step', name: step.name, seconds, limitSeconds: limit.limitSeconds })
    }
  }
  return warnings
}

function message({ kind, name, seconds, limitSeconds }: Warning): string {
  const share = Math.round((seconds / limitSeconds) * 100)
  return `${kind} "${name}" took ${seconds.toFixed(1)}s of its ${limitSeconds}s limit (${share}%)`
}

export function annotations(warnings: readonly Warning[]): string[] {
  return warnings.map(warning => {
    const text = message(warning)
      .replaceAll('%', '%25')
      .replaceAll('\r', '%0D')
      .replaceAll('\n', '%0A')
    return `::warning title=Timeout headroom::${text}`
  })
}

export function summary(warnings: readonly Warning[]): string {
  const cell = (value: string): string => value.replaceAll('|', '\\|').replaceAll('\n', ' ')
  const rows = warnings.map(
    warning =>
      `| ${warning.kind} | ${cell(warning.name)} | ${warning.seconds.toFixed(1)}s | ${warning.limitSeconds}s |`,
  )
  return [
    '### Timeout headroom',
    '',
    `Tests above ${TEST_HEADROOM_FRACTION * 100}% of their timeout and steps above ${STEP_HEADROOM_FRACTION * 100}% of their \`timeout-minutes\`. Reporting only; it never fails the job.`,
    '',
    '| Kind | Name | Duration | Limit |',
    '| --- | --- | --- | --- |',
    ...rows,
    '',
  ].join('\n')
}

async function currentJobSteps(env: NodeJS.ProcessEnv): Promise<ApiStep[]> {
  const { GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, RUNNER_NAME, GH_TOKEN } = env
  if (!GITHUB_REPOSITORY || !GITHUB_RUN_ID || !GITHUB_RUN_ATTEMPT || !RUNNER_NAME || !GH_TOKEN) {
    throw new Error(
      'GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_RUN_ATTEMPT, RUNNER_NAME and GH_TOKEN are required',
    )
  }
  // A matrix job is told apart from its siblings by the runner it is running on. One run holds
  // well under 300 jobs, so three pages read in parallel cover it.
  const pages = await Promise.all(
    [1, 2, 3].map(async page => {
      const url = `https://api.github.com/repos/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}/attempts/${GITHUB_RUN_ATTEMPT}/jobs?per_page=100&page=${page}`
      const response = await fetch(url, {
        headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(20_000),
      })
      if (!response.ok) throw new Error(`jobs API returned ${response.status}`)
      const { jobs } = (await response.json()) as {
        jobs: { runner_name?: string; status: string; steps?: ApiStep[] }[]
      }
      return jobs
    }),
  )
  const job = pages
    .flat()
    .find(({ runner_name, status }) => runner_name === RUNNER_NAME && status === 'in_progress')
  if (job) return job.steps ?? []
  throw new Error(`no in-progress job found on runner ${RUNNER_NAME}`)
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2)
  const warnings: Warning[] = []
  try {
    if (command === 'tests') {
      const [timeoutSeconds, ...reports] = args
      const limit = Number(timeoutSeconds)
      if (!(limit > 0) || reports.length === 0) {
        throw new Error('usage: tests <timeout-seconds> <junit.xml>...')
      }
      let testcases = 0
      for (const report of reports) {
        try {
          const xml = readFileSync(report, 'utf8')
          testcases += [...xml.matchAll(/<testcase\b/g)].length
          warnings.push(...slowTests(xml, limit))
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
        }
      }
      // A report that is missing or empty must not read as a clean run.
      if (testcases === 0) throw new Error(`no test cases found in ${reports.join(', ')}`)
    } else if (command === 'steps') {
      const [workflowFile, jobId] = args
      if (!workflowFile || !jobId) throw new Error('usage: steps <workflow-file> <job-id>')
      const limits = stepLimits(readFileSync(workflowFile, 'utf8'), jobId)
      const steps = await currentJobSteps(process.env)
      if (!steps.some(step => limits.some(({ pattern }) => pattern.test(step.name)))) {
        throw new Error(`no step of job ${jobId} matched a timeout-minutes limit`)
      }
      warnings.push(...slowSteps(steps, limits))
    } else {
      throw new Error('usage: timeout-headroom.mts tests|steps ...')
    }
  } catch (err) {
    // A failed measurement must not fail the build it measures.
    const reason = err instanceof Error ? err.message : String(err)
    console.log(`::notice title=Timeout headroom::skipped: ${reason}`)
    return
  }
  for (const line of annotations(warnings)) console.log(line)
  const summaryFile = process.env['GITHUB_STEP_SUMMARY']
  if (warnings.length > 0 && summaryFile) appendFileSync(summaryFile, summary(warnings))
}

if (import.meta.main) await main()
