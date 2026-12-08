import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'

export type Area = 'backend' | 'web' | 'cloudflare-worker' | 'lambdas'

type AreaConfig = {
  /** The publish workflow file infra validates the dispatched run against. */
  workflowFile: string
  sourceWorkflow: string
  eventType: string
  /** The Main tests sentinel job that succeeds only when every suite of the area passed. */
  gateJob: string
  /** A publish run that changed no deployable input skips this job; such a run is not deployable. */
  intentJob?: string
}

export const AREAS: Record<Area, AreaConfig> = {
  backend: {
    workflowFile: 'main-backend.yml',
    sourceWorkflow: 'main-backend',
    eventType: 'vouchington-deploy-backend-v2',
    gateJob: 'backend-deploy-gate',
    intentJob: 'backend-deploy-intent',
  },
  web: {
    workflowFile: 'main-web.yml',
    sourceWorkflow: 'main-web',
    eventType: 'vouchington-deploy-web-v2',
    gateJob: 'web-deploy-gate',
    intentJob: 'web-deploy-intent',
  },
  'cloudflare-worker': {
    workflowFile: 'main-cloudflare-worker.yml',
    sourceWorkflow: 'main-cloudflare-worker',
    eventType: 'vouchington-deploy-cloudflare-worker-v2',
    gateJob: 'cloudflare-worker-deploy-gate',
  },
  lambdas: {
    workflowFile: 'main-lambdas.yml',
    sourceWorkflow: 'main-lambdas',
    eventType: 'vouchington-deploy-lambdas-v2',
    gateJob: 'lambdas-deploy-gate',
  },
}

export type Run = {
  id: string
  attempt: string
  headSha: string
  status: string
  conclusion: string | null
}

/** Everything the decision reads from GitHub; tests inject a fake. */
export type GitHubReads = {
  /** Push runs on main of a workflow file, newest first. */
  runs(workflowFile: string): Run[]
  /** Job name to conclusion for the latest attempt of a run. */
  jobs(runId: string): Map<string, string | null>
  /** Whether `head` is `base` or descends from it. */
  isAncestorOrSame(base: string, head: string): boolean
  /** Whether a dispatch of this exact run attempt was already recorded. */
  dispatched(area: Area, run: Run): boolean
}

export type Deploy = {
  area: Area
  event_type: string
  source_workflow: string
  revision: string
  run_id: string
  run_attempt: string
}

export type Decision = { area: Area; deploy?: Deploy; reason: string }

const MAX_MAIN_TESTS_RUNS = 30
const MAIN_TESTS = 'main-tests.yml'

/**
 * The newest Main tests run whose area gate passed. A run that succeeded passed every gate; any
 * other completed run may still have passed this area's, because a red or replaced suite of
 * another area leaves the whole run failed or cancelled.
 */
function newestPassingTestedRun(area: Area, reads: GitHubReads): Run | undefined {
  const gate = AREAS[area].gateJob
  for (const run of reads.runs(MAIN_TESTS).slice(0, MAX_MAIN_TESTS_RUNS)) {
    if (run.status !== 'completed') continue
    if (run.conclusion === 'success' || reads.jobs(run.id).get(gate) === 'success') return run
  }
  return undefined
}

/**
 * Decides one area from the current state, not from the event that woke it, so it makes the same
 * choice whichever of "tests passed" and "publish finished" came last. The tested revision S is the
 * newest one whose area suites passed. The deployable run is the newest publish run at or before S.
 * Infra deploys exactly the run it is sent, so the publish run's revision is sent, never S.
 */
export function decideArea(area: Area, reads: GitHubReads): Decision {
  const config = AREAS[area]
  const tested = newestPassingTestedRun(area, reads)
  if (!tested) return { area, reason: 'no Main tests run has passed this area yet' }
  for (const run of reads.runs(config.workflowFile)) {
    if (!reads.isAncestorOrSame(run.headSha, tested.headSha)) continue
    if (run.status !== 'completed') {
      return { area, reason: `publish run ${run.id} for ${run.headSha} is still running` }
    }
    if (run.conclusion !== 'success') {
      return { area, reason: `publish run ${run.id} for ${run.headSha} ended ${run.conclusion}` }
    }
    // A successful run without the intent job changed no deployable input: step past it.
    if (config.intentJob && reads.jobs(run.id).get(config.intentJob) !== 'success') continue
    if (reads.dispatched(area, run)) {
      return { area, reason: `publish run ${run.id} was already dispatched` }
    }
    return {
      area,
      reason: `tests passed on ${tested.headSha}; deploying publish run ${run.id} (${run.headSha})`,
      deploy: {
        area,
        event_type: config.eventType,
        source_workflow: config.sourceWorkflow,
        revision: run.headSha,
        run_id: run.id,
        run_attempt: run.attempt,
      },
    }
  }
  return { area, reason: `no deployable publish run at or before ${tested.headSha}` }
}

export function decide(reads: GitHubReads): Decision[] {
  return (Object.keys(AREAS) as Area[]).map(area => decideArea(area, reads))
}

/** The commit status written on the published commit after a successful dispatch. */
export const markerContext = (area: Area): string => `staging-deploy/${area}`
export const markerDescription = (run: Pick<Run, 'id' | 'attempt'>): string =>
  `dispatched run ${run.id} attempt ${run.attempt}`

function gh(args: string[]): string {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    timeout: 60_000,
    maxBuffer: 32 * 1024 * 1024,
  })
}

function tsv(out: string): string[][] {
  return out
    .split('\n')
    .filter(Boolean)
    .map(line => line.split('\t'))
}

export function githubReads(repository: string): GitHubReads {
  const runsCache = new Map<string, Run[]>()
  const jobsCache = new Map<string, Map<string, string | null>>()
  return {
    runs(workflowFile) {
      const cached = runsCache.get(workflowFile)
      if (cached) return cached
      const out = gh([
        'api',
        `repos/${repository}/actions/workflows/${workflowFile}/runs?branch=main&event=push&per_page=50`,
        '--jq',
        '.workflow_runs[] | [.id, .run_attempt, .head_sha, .status, .conclusion] | @tsv',
      ])
      const runs = tsv(out).map(([id, attempt, headSha, status, conclusion]) => ({
        id: id ?? '',
        attempt: attempt ?? '',
        headSha: headSha ?? '',
        status: status ?? '',
        conclusion: conclusion || null,
      }))
      runsCache.set(workflowFile, runs)
      return runs
    },
    jobs(runId) {
      const cached = jobsCache.get(runId)
      if (cached) return cached
      const out = gh([
        'api',
        '--paginate',
        `repos/${repository}/actions/runs/${runId}/jobs?filter=latest&per_page=100`,
        '--jq',
        '.jobs[] | [.name, .conclusion] | @tsv',
      ])
      const jobs = new Map<string, string | null>()
      for (const [name, conclusion] of tsv(out)) jobs.set(name ?? '', conclusion || null)
      jobsCache.set(runId, jobs)
      return jobs
    },
    isAncestorOrSame(base, head) {
      if (base === head) return true
      const status = gh([
        'api',
        `repos/${repository}/compare/${base}...${head}`,
        '--jq',
        '.status',
      ]).trim()
      return status === 'ahead' || status === 'identical'
    },
    dispatched(area, run) {
      const out = gh([
        'api',
        `repos/${repository}/commits/${run.headSha}/statuses?per_page=100`,
        '--jq',
        '.[] | select(.state == "success") | [.context, .description] | @tsv',
      ])
      const marker = `${markerContext(area)}\t${markerDescription(run)}`
      return out.split('\n').includes(marker)
    },
  }
}

if (import.meta.main) {
  const repository = process.env['GITHUB_REPOSITORY'] ?? ''
  if (!repository) throw new Error('GITHUB_REPOSITORY is required')
  const decisions = decide(githubReads(repository))
  const deploys = decisions.flatMap(({ deploy }) => (deploy ? [deploy] : []))
  const lines = decisions.map(({ area, reason }) => `- ${area}: ${reason}`)
  console.log(lines.join('\n'))
  const summary = process.env['GITHUB_STEP_SUMMARY']
  if (summary) appendFileSync(summary, `## Staging deploy gate\n\n${lines.join('\n')}\n`)
  const output = process.env['GITHUB_OUTPUT']
  if (output) appendFileSync(output, `deploys=${JSON.stringify(deploys)}\n`)
}
