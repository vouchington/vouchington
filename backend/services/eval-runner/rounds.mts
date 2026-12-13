import type { getEvalCaseForRun } from '@services/evals/cases'
import type { Progress } from '@services/evals/job-store'

type Snapshot = Awaited<ReturnType<typeof getEvalCaseForRun>>
const targets = { critical: 80, high: 70, medium: 60, low: 50 }

export function decided(
  priority: Snapshot['priority'],
  planned: number,
  successes: number,
  remaining: number,
) {
  const needed = Math.ceil((targets[priority] * planned) / 100)
  return successes >= needed || successes + remaining < needed
}

// Both opening attempts travel together. Only the second batch can depend on their verdict.
export function planRequests(progress: Progress, cases: Snapshot[]) {
  const { arms, armIndex, planned, round, attempts } = progress
  const promptId = arms[armIndex]!.prompt_version_id
  const passes = new Map<string, number>()
  for (const observation of attempts) {
    if (observation.prompt_version_id === promptId && observation.passed) {
      const id = observation.eval_case_id
      passes.set(id, (passes.get(id) ?? 0) + 1)
    }
  }
  const count = progress.completeSuite ? planned : round === 1 ? Math.min(2, planned) : planned - 2
  return cases.flatMap(snapshot => {
    if (round === 2) {
      if (decided(snapshot.priority, planned, passes.get(snapshot.id) ?? 0, count)) return []
    }
    return Array.from({ length: count }, (_, index) => {
      const ordinal = index + (round === 1 ? 1 : 3)
      return { snapshot, ordinal, id: `${snapshot.id}_${ordinal}` }
    })
  })
}

// Submit every arm in a round before polling any of them. A receipt without
// observations is still pending. A failed submission also has observations.
export function nextStep(progress: Progress, cases: Snapshot[]) {
  const { arms, attempts } = progress
  const observed = new Set<string>()
  for (const attempt of attempts) {
    if (progress.round === 1 || attempt.attempt_number > 2) observed.add(attempt.prompt_version_id)
  }
  let pending: number | undefined
  for (const [index, arm] of arms.entries()) {
    if (
      observed.has(arm.prompt_version_id) ||
      (arm.provider !== 'openai' && arm.provider_batch_ids.length < progress.round - 1)
    )
      continue
    progress.armIndex = index
    if (arm.provider_batch_ids.length === progress.round) {
      pending ??= index
    } else if (planRequests(progress, cases).length) {
      progress.phase = 'ready'
      return true
    }
  }
  if (pending === undefined) return false
  progress.armIndex = pending
  progress.phase = 'polling'
  return true
}
