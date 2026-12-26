import { parse as load } from 'yaml'

const BUILD_WEB_TARGETS = './.github/actions/build-web-targets'
// Reserve one minute for manifest stamping, runtime upload and step overhead.
const RUNTIME_UPLOAD_SECONDS = 60
const KILL_GRACE_SECONDS = 13
const ACTION_PATH = '.github/actions/build-web-targets/action.yml'
const RESTORED_TARGETS_STEP = 'Validate restored web build runtime paths'
const BUILD_TARGETS_STEP = 'Build web targets'

type Step = { uses?: string; with?: Record<string, unknown>; 'timeout-minutes'?: unknown }
type Workflow = { jobs?: Record<string, { 'runs-on'?: unknown; steps?: Step[] }> }
type CompositeAction = { runs?: { steps?: Array<{ name?: string; run?: string }> } }
export type Deadlines = {
  lookup: number
  compilerRestore: number
  archive: number
  restore: number
  verify: number
  build: number
  killGrace: number
}
export type BuildWebTargetsUse = { job: string; runsOn: unknown; mode: unknown }
export type CallerTimeout = { mode: unknown; job: string; timeoutMinutes: unknown }

export function buildWebTargetsUses(
  workflows: Record<string, Workflow>,
): (BuildWebTargetsUse & CallerTimeout)[] {
  return Object.entries(workflows).flatMap(([file, workflow]) =>
    Object.entries(workflow.jobs ?? {}).flatMap(([jobName, job]) =>
      (job.steps ?? []).flatMap(step =>
        step.uses === BUILD_WEB_TARGETS
          ? [
              {
                job: `${file}#${jobName}`,
                runsOn: job['runs-on'],
                timeoutMinutes: step['timeout-minutes'],
                mode: step.with?.['shared-build-cache-mode'],
              },
            ]
          : [],
      ),
    ),
  )
}
function literalLabel(runsOn: unknown): string | undefined {
  return typeof runsOn === 'string' && !runsOn.includes('${{') ? runsOn : undefined
}
export function runnerParityViolations(uses: readonly BuildWebTargetsUse[]): string[] {
  const violations = uses.flatMap(use =>
    literalLabel(use.runsOn) === undefined
      ? [`${use.job}: runs-on must be one literal label, got ${JSON.stringify(use.runsOn)}`]
      : [],
  )
  const jobsByLabel = new Map<string, string[]>()
  for (const use of uses) {
    const label = literalLabel(use.runsOn)
    if (label === undefined) continue
    jobsByLabel.set(label, [...(jobsByLabel.get(label) ?? []), use.job])
  }
  if (jobsByLabel.size > 1) {
    const groups = [...jobsByLabel].map(([label, jobs]) => `${label}: ${jobs.join(', ')}`)
    violations.push(`build-web-targets jobs span more than one runner label (${groups.join('; ')})`)
  }
  return violations
}
export function boundedSeconds(action: string, command: string): number {
  const match = new RegExp(`run-bounded\\.py" ([1-9]\\d*) ${command}`).exec(action)
  if (!match) throw new TypeError(`build-web-targets must run ${command} under run-bounded.py`)
  return Number(match[1])
}
function stepRun(action: string, name: string): string {
  const composite = load(action) as CompositeAction
  return composite.runs?.steps?.find(step => step.name === name)?.run ?? ''
}

function timedSeconds(action: string, name: string, count: number): number {
  const run = stepRun(action, name)
  const limits = [...run.matchAll(/timeout -k ([1-9]\d*)s ([1-9]\d*)s /g)]
  if (limits.length !== count) throw new TypeError(`build-web-targets must bound ${name}`)
  return limits.reduce((sum, limit) => sum + Number(limit[1]) + Number(limit[2]), 0)
}
function actionScript(
  action: string,
  stepName: string,
  path: string,
  sources: ReadonlyMap<string, string>,
): string {
  if (stepRun(action, stepName) !== `bash ${path}`) {
    throw new TypeError(`build-web-targets step ${stepName} must run ${path}`)
  }
  const script = sources.get(path)
  if (script === undefined) throw new Error(`Missing ${path}`)
  return script
}
export function readDeadlines(action: string, sources: ReadonlyMap<string, string>): Deadlines {
  return {
    lookup: timedSeconds(action, 'Locate compiler cache on main', 1),
    compilerRestore: timedSeconds(action, 'Restore compiler cache from a main push', 3),
    archive: timedSeconds(action, 'Archive web runtime with symlinks and executable modes', 1),
    restore: timedSeconds(action, 'Restore shared web build runtime paths', 2),
    verify: boundedSeconds(
      actionScript(
        action,
        RESTORED_TARGETS_STEP,
        'ci/build-infra/validate-restored-web-targets.sh',
        sources,
      ),
      'node ci/web-build-cache-manifest\\.mts verify',
    ),
    build: boundedSeconds(
      actionScript(action, BUILD_TARGETS_STEP, 'ci/build-infra/build-web-targets.sh', sources),
      'node ci/setup-web-integration\\.mts',
    ),
    killGrace: KILL_GRACE_SECONDS,
  }
}
export function expectedMinutes(deadlines: Deadlines, mode: unknown): number {
  const work =
    mode === 'producer'
      ? deadlines.lookup +
        deadlines.compilerRestore +
        deadlines.build +
        deadlines.archive +
        RUNTIME_UPLOAD_SECONDS
      : deadlines.restore + deadlines.verify + 60
  return Math.ceil((work + deadlines.killGrace) / 60)
}
export function timeoutViolations(
  callers: readonly CallerTimeout[],
  deadlines: Deadlines,
): string[] {
  return callers.flatMap(caller => {
    const expected = expectedMinutes(deadlines, caller.mode)
    return caller.timeoutMinutes === expected
      ? []
      : [
          `${caller.job}: timeout-minutes is ${JSON.stringify(caller.timeoutMinutes)}, expected ${expected} for ${String(caller.mode)}`,
        ]
  })
}
export function buildWebTargetsContractViolations(sources: ReadonlyMap<string, string>): string[] {
  const workflows = Object.fromEntries(
    [...sources].flatMap(([path, source]) =>
      path.startsWith('.github/workflows/')
        ? [[path.slice('.github/workflows/'.length), load(source) as Workflow]]
        : [],
    ),
  ) as Record<string, Workflow>
  const uses = buildWebTargetsUses(workflows)
  const violations: string[] = []
  const modes = new Set(uses.map(use => use.mode))
  if (modes.size !== 2 || !new Set(['producer', 'consumer']).isSubsetOf(modes))
    violations.push('build-web-targets must have producer and consumer callers')
  violations.push(...runnerParityViolations(uses))
  if (!uses.some(caller => caller.job === 'checks-static.yml#static-web'))
    violations.push('checks-static.yml#static-web must call build-web-targets')
  const action = sources.get(ACTION_PATH)
  if (action === undefined) throw new Error(`Missing ${ACTION_PATH}`)
  violations.push(...timeoutViolations(uses, readDeadlines(action, sources)))
  return violations
}
