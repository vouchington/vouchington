import { ACTION, setupNodePnpm, type Step } from './workflow-cache-pnpm-parsing.mts'

/** Validate setup action inputs and deadlines in workflow and composite steps. */
export function setupStepViolations(
  setupSteps: readonly { owner: string; step: Step }[],
  backendDefault: string | undefined,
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
        input !== (setupNodePnpm(step) ? 'install-scripts' : 'warm-emulator')
      )
        violations.push(`${owner}: unexpected setup input ${input}`)
    const rawDeadline = step.with?.['deadline-seconds']
    if (owner === `${ACTION}setup-backend/action.yml` && setupNodePnpm(step)) {
      // The caller owns the timeout. Require the composite to forward its input unchanged.
      if (rawDeadline !== '${{ inputs.deadline-seconds }}')
        violations.push(`${owner}: setup must forward deadline-seconds`)
    } else {
      const cap = step['timeout-minutes']
      const deadline = Number(rawDeadline ?? (setupNodePnpm(step) ? undefined : backendDefault))
      if (
        typeof cap === 'number' && (!setupNodePnpm(step) || cap <= 5)
          ? !Number.isInteger(deadline) || deadline <= 0 || deadline >= cap * 60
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
