import { parse as load } from 'yaml'

const BUILD_WEB_TARGETS = './.github/actions/build-web-targets'
const POST_DEADLINE_MARGIN_SECONDS = 60
const KILL_GRACE_SECONDS = 13
const ACTION_PATH = '.github/actions/build-web-targets/action.yml'
const RESTORED_TARGETS_STEP = 'Validate restored web build runtime paths'
const BUILD_TARGETS_STEP = 'Build web targets'

type Step = { uses?: string; with?: Record<string, unknown>; 'timeout-minutes'?: unknown }
type Workflow = { jobs?: Record<string, { 'runs-on'?: unknown; steps?: Step[] }> }
type CompositeAction = { runs?: { steps?: Array<{ name?: string; run?: string }> } }
export type Deadlines = { restore: number; verify: number; build: number; killGrace: number }
export type BuildWebTargetsUse = { job: string; runsOn: unknown; mode: unknown }
export type CallerTimeout = { mode: unknown; job: string; timeoutMinutes: unknown }

export function buildWebTargetsUses(workflows: Record<string, Workflow>): BuildWebTargetsUse[] {
  return Object.entries(workflows).flatMap(([file, workflow]) =>
    Object.entries(workflow.jobs ?? {}).flatMap(([jobName, job]) =>
      (job.steps ?? []).flatMap(step =>
        step.uses === BUILD_WEB_TARGETS
          ? [
              {
                job: `${file}#${jobName}`,
                runsOn: job['runs-on'],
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
export function restoreSeconds(action: string): number {
  const composite = load(action) as CompositeAction
  const restore =
    composite.runs?.steps?.find(step => step.run?.includes('download-artifact'))?.run ?? ''
  const limits = [...restore.matchAll(/timeout -k (\d+)s (\d+)s (?:bash|tar) /g)]
  if (limits.length !== 2) throw new TypeError('build-web-targets must bound its artifact restore')
  return limits.reduce((sum, limit) => sum + Number(limit[1]) + Number(limit[2]), 0)
}
function actionScript(
  action: string,
  stepName: string,
  sources: ReadonlyMap<string, string>,
): string {
  const composite = load(action) as CompositeAction
  const run = composite.runs?.steps?.find(step => step.name === stepName)?.run
  const match = run && /^bash "\$GITHUB_WORKSPACE\/(.+)"$/.exec(run)
  if (!match) throw new TypeError(`build-web-targets step ${stepName} must run a workspace script`)
  const script = sources.get(match[1])
  if (script === undefined) throw new Error(`Missing ${match[1]}`)
  return script
}
export function readDeadlines(action: string, sources: ReadonlyMap<string, string>): Deadlines {
  return {
    restore: restoreSeconds(action),
    verify: boundedSeconds(
      actionScript(action, RESTORED_TARGETS_STEP, sources),
      'node ci/web-build-cache-manifest\\.mts verify',
    ),
    build: boundedSeconds(
      actionScript(action, BUILD_TARGETS_STEP, sources),
      'node ci/setup-web-integration\\.mts',
    ),
    killGrace: KILL_GRACE_SECONDS,
  }
}
export function expectedMinutes(deadlines: Deadlines, mode: unknown): number {
  const work = mode === 'producer' ? deadlines.build : deadlines.restore + deadlines.verify
  return Math.ceil((work + deadlines.killGrace + POST_DEADLINE_MARGIN_SECONDS) / 60)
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
  const callers = Object.entries(workflows).flatMap(([file, workflow]) =>
    Object.entries(workflow.jobs ?? {}).flatMap(([jobName, job]) =>
      (job.steps ?? []).flatMap(step =>
        step.uses === BUILD_WEB_TARGETS
          ? [
              {
                job: `${file}#${jobName}`,
                mode: step.with?.['shared-build-cache-mode'],
                timeoutMinutes: step['timeout-minutes'],
              },
            ]
          : [],
      ),
    ),
  )
  if (!callers.some(caller => caller.job === 'checks-static.yml#static-web'))
    violations.push('checks-static.yml#static-web must call build-web-targets')
  const action = sources.get(ACTION_PATH)
  if (action === undefined) throw new Error(`Missing ${ACTION_PATH}`)
  violations.push(...timeoutViolations(callers, readDeadlines(action, sources)))
  return violations
}
