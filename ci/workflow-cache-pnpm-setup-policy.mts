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
  for (const { owner, step } of setupSteps) {
    for (const input of Object.keys(step.with ?? {}))
      if (
        input !== 'deadline-seconds' &&
        input !== 'install-attempt-timeout-seconds' &&
        input !== (setupNodePnpm(step) ? 'install-scripts' : 'warm-emulator')
      )
        violations.push(`${owner}: unexpected setup input ${input}`)
    const attemptKey = 'install-attempt-timeout-seconds'
    const rawDeadline = step.with?.['deadline-seconds']
    if (owner === `${ACTION}setup-backend/action.yml` && setupNodePnpm(step)) {
      // The caller owns the timeout. Require the composite to forward its input unchanged.
      if (rawDeadline !== '${{ inputs.deadline-seconds }}')
        violations.push(`${owner}: setup must forward deadline-seconds`)
      if (step.with?.[attemptKey] !== '${{ inputs.install-attempt-timeout-seconds }}')
        violations.push(`${owner}: setup must forward ${attemptKey}`)
    } else {
      const cap = step['timeout-minutes']
      const defaults = setupNodePnpm(step) ? undefined : backendInputs
      // setup-node-pnpm v6 defaults to a 270s deadline and 80s per attempt.
      const deadline = Number(rawDeadline ?? defaults?.['deadline-seconds']?.default ?? 270)
      if (!fitsRetry(step, deadline, defaults))
        violations.push(`${owner}: setup deadline must fit two install attempts and backoff`)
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

// Match setup-node-pnpm v6's positiveInteger syntax before converting YAML inputs.
function positiveInteger(raw: unknown): number {
  const text = String(raw).trim()
  return /^[1-9]\d*$/u.test(text) ? Number(text) : Number.NaN
}

function fitsRetry(step: Step, deadline: number, defaults: Host['inputs']): boolean {
  const attempt = positiveInteger(
    step.with?.['install-attempt-timeout-seconds'] ??
      defaults?.['install-attempt-timeout-seconds']?.default ??
      80,
  )
  const graceMs = positiveInteger(step.env?.INSTALL_KILL_GRACE_MS ?? 10000)
  const backoffMs = positiveInteger(step.env?.INSTALL_RETRY_BACKOFF_MS ?? 5000)
  // Budget for binary downloads before install. v6 checks the actual remaining
  // time again at runtime and skips a retry if downloads took too long.
  const downloads = deadline === 45 ? 12 : deadline === 60 ? 11 : 15
  const remainingMs = (deadline - downloads - attempt) * 1000 - backoffMs - graceMs
  // attemptLimitMs reserves another shutdown window before admitting the retry.
  return remainingMs - graceMs >= attempt * 1000
}
