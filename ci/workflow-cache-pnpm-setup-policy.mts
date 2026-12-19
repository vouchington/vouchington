import { ACTION, setupNodePnpm, type Host, type Step } from './workflow-cache-pnpm-parsing.mts'

/** Validate setup action inputs and deadlines in workflow and composite steps. */
export function setupStepViolations(
  setupSteps: readonly { owner: string; step: Step }[],
  backendInputs: Host['inputs'],
): {
  violations: string[]
  scriptFree: string[]
} {
  const violations: string[] = []
  const scriptFree: string[] = []
  const idleKey = 'install-attempt-timeout-seconds'
  for (const { owner, step } of setupSteps) {
    for (const input of Object.keys(step.with ?? {}))
      if (
        input !== 'deadline-seconds' &&
        input !== idleKey &&
        input !== (setupNodePnpm(step) ? 'install-scripts' : 'warm-emulator')
      )
        violations.push(`${owner}: unexpected setup input ${input}`)
    const rawDeadline = step.with?.['deadline-seconds']
    if (owner === `${ACTION}setup-backend/action.yml` && setupNodePnpm(step)) {
      // The caller owns the timeout. Require the composite to forward its input unchanged.
      if (rawDeadline !== '${{ inputs.deadline-seconds }}')
        violations.push(`${owner}: setup must forward deadline-seconds`)
      if (step.with?.[idleKey] !== '${{ inputs.install-attempt-timeout-seconds }}')
        violations.push(`${owner}: setup must forward ${idleKey}`)
    } else {
      const cap = step['timeout-minutes']
      const defaults = setupNodePnpm(step) ? undefined : backendInputs
      const deadline = Number(rawDeadline ?? defaults?.['deadline-seconds']?.default ?? 270)
      const idleSeconds = positiveInteger(
        step.with?.[idleKey] ?? defaults?.[idleKey]?.default ?? 15,
      )
      if (!fitsRetry(step, deadline, idleSeconds))
        violations.push(`${owner}: setup deadline must fit a retry after an idle install`)
      if (
        typeof cap === 'number' && (!setupNodePnpm(step) || cap <= 5)
          ? (setupNodePnpm(step) && rawDeadline === undefined) ||
            !Number.isInteger(deadline) ||
            deadline <= 0 ||
            deadline >= cap * 60
          : rawDeadline !== undefined
      )
        violations.push(`${owner}: deadline is not below the step cap`)
    }
    if (step.with && 'install-scripts' in step.with && step.with['install-scripts'] !== 'false')
      violations.push(`${owner}: install-scripts must be false`)
    if (step.with?.['install-scripts'] === 'false') scriptFree.push(owner)
  }
  return { violations, scriptFree }
}

// Match setup-node-pnpm v7's positiveInteger syntax before converting YAML inputs.
function positiveInteger(raw: unknown): number {
  const text = String(raw).trim()
  return /^[1-9]\d*$/u.test(text) ? Number(text) : Number.NaN
}

function fitsRetry(step: Step, deadline: number, idleSeconds: number): boolean {
  const typicalSeconds = 20
  const graceMs = positiveInteger(step.env?.INSTALL_KILL_GRACE_MS ?? 1000)
  const backoffMs = positiveInteger(step.env?.INSTALL_RETRY_BACKOFF_MS ?? 1000)
  // v7 resets the silence window on output or byte progress. Model a stall from
  // the start. After progress, the actual time left may no longer fit a retry.
  const downloads = deadline === 45 ? 7 : deadline === 60 ? 11 : 15
  const remainingMs = (deadline - downloads - idleSeconds) * 1000 - backoffMs - 2 * graceMs
  return remainingMs >= typicalSeconds * 1000
}
