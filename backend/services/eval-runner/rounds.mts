import type { getEvalCaseForRun } from '@services/evals/cases'
import type { Progress } from '@services/evals/job-store'

type Snapshot = Awaited<ReturnType<typeof getEvalCaseForRun>>
const targets = { critical: 80, high: 70, medium: 60, low: 50 }

// A rate or a baseline needs the full sample. Only a verdict arm has a target.
export function planRequests(progress: Progress, cases: Snapshot[]) {
  const { arms, armIndex, planned, round, attempts, verdictPromptId } = progress
  const promptId = arms[armIndex]!.prompt_version_id
  if (verdictPromptId !== promptId) {
    return cases.flatMap(snapshot =>
      Array.from({ length: planned }, (_, index) => ({
        snapshot,
        ordinal: index + 1,
        id: `${snapshot.id}_${index + 1}`,
      })),
    )
  }
  const passes = new Map<string, number>()
  for (const observation of attempts) {
    if (observation.prompt_version_id === promptId && observation.passed) {
      const id = observation.eval_case_id
      passes.set(id, (passes.get(id) ?? 0) + 1)
    }
  }
  const remaining = planned - round + 1
  return cases.flatMap(snapshot => {
    if (remaining <= 0) return []
    const needed = Math.ceil((targets[snapshot.priority] * planned) / 100)
    const count = passes.get(snapshot.id) ?? 0
    if (round > 2 && (count >= needed || count + remaining < needed)) return []
    return [{ snapshot, ordinal: round, id: `${snapshot.id}_${round}` }]
  })
}
