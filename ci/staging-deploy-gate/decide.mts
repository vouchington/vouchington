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
  /**
   * Job name to conclusion. `latest` is the newest attempt only; `all` also reads earlier attempts
   * and reports a job as successful if any attempt succeeded, because a rerun of failed jobs does
   * not repeat a job that already passed.
   */
  jobs(runId: string, scope: 'latest' | 'all'): Map<string, string | null>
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
 * The newest Main tests run whose area gate passed. Only the gate job counts, never the run's own
 * conclusion: a run from before the gates existed lacks a suite and is not evidence, and a red or
 * replaced suite of another area leaves the whole run failed or cancelled.
 */
function newestPassingTestedRun(area: Area, reads: GitHubReads): Run | undefined {
  const gate = AREAS[area].gateJob
  for (const run of reads.runs(MAIN_TESTS).slice(0, MAX_MAIN_TESTS_RUNS)) {
    if (run.status !== 'completed') continue
    if (reads.jobs(run.id, 'latest').get(gate) === 'success') return run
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
    if (config.intentJob && reads.jobs(run.id, 'all').get(config.intentJob) !== 'success') continue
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
