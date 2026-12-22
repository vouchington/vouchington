import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions'
import type { getEvalCaseForRun } from '@services/evals/case-reads'
import { caseTarget } from '@services/evals/scoring'
import type { Progress } from '@services/evals/job-store'

type Snapshot = Awaited<ReturnType<typeof getEvalCaseForRun>>

type Counts = { passes: number; failures: number }

export function countGrade(counts: Map<string, Counts>, id: string, passed: boolean | null) {
  if (passed === null) return
  const row = counts.get(id) ?? { passes: 0, failures: 0 }
  counts.set(
    id,
    passed ? { ...row, passes: row.passes + 1 } : { ...row, failures: row.failures + 1 },
  )
}

export function armProgress(progress: Progress) {
  const promptId = progress.arms[progress.armIndex]!.prompt_version_id
  const grades = new Map<string, Counts>()
  const observed = new Set<string>()
  for (const row of progress.attempts) {
    if (row.prompt_version_id !== promptId) continue
    observed.add(`${row.eval_case_id}_${row.attempt_number}`)
    countGrade(grades, row.eval_case_id, row.passed)
  }
  return { grades, observed }
}

export function decided(
  snapshot: Pick<Snapshot, 'priority' | 'required'>,
  planned: number,
  counts: Counts | undefined,
) {
  if (!counts) return false
  const { needed } = caseTarget(snapshot, planned)
  // Only graded failures rule out a target. An ungraded attempt is not a miss.
  return counts.passes >= needed || counts.failures > planned - needed
}

// Both opening attempts travel together. Only the second batch can depend on their verdict.
export function planRequests(progress: Progress, cases: Snapshot[]) {
  const { planned, round } = progress
  const { grades } = armProgress(progress)
  const count = progress.completeSuite ? planned : round === 1 ? Math.min(2, planned) : planned - 2
  return cases.flatMap(snapshot => {
    if (round === 2) {
      if (decided(snapshot, planned, grades.get(snapshot.id))) return []
    }
    return Array.from({ length: count }, (_, index) => {
      const ordinal = index + (round === 1 ? 1 : 3)
      return { snapshot, ordinal, id: `${snapshot.id}_${ordinal}` }
    })
  })
}

// Submit every arm in a round before polling any of them. A receipt without
// observations is still pending. A failed submission also has observations.
export function nextStep(progress: Progress, cases: Snapshot[]): Progress | undefined {
  const { arms, attempts } = progress
  const observed = new Set<string>()
  for (const attempt of attempts) {
    if (progress.round === 1 || attempt.attempt_number > 2) observed.add(attempt.prompt_version_id)
  }
  let pending: number | undefined
  for (const [index, arm] of arms.entries()) {
    if (
      observed.has(arm.prompt_version_id) ||
      (progress.keyId === null &&
        !isDecisionArm(arm) &&
        arm.provider_batch_ids.length < progress.round - 1)
    )
      continue
    if (arm.provider_batch_ids.length === progress.round) {
      pending ??= index
    } else if (planRequests({ ...progress, armIndex: index }, cases).length) {
      return { ...progress, armIndex: index, phase: 'ready' }
    }
  }
  if (pending === undefined) return
  return { ...progress, armIndex: pending, phase: 'polling' }
}

// Production equivalence controls calibration. Gemini also needs synchronous replay fencing.
export function isDecisionArm(arm: Progress['arms'][number]) {
  return arm.is_production_equivalent || arm.model === GEMINI_DECISION_MODEL
}
