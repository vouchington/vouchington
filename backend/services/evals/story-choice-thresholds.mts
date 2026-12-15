import type { Attempt, Run } from './run-types.mts'
import { bestThresholdPoint, validatePrecisionFloor, type ThresholdPoint } from './thresholds.mts'

const scale = 10_000

type Scores = Pick<Attempt, 'candidate_scores' | 'eval_case_id' | 'passed' | 'prompt_version_id'> &
  Pick<Run['arms'][number], 'is_production_equivalent'>

function topCandidate(scores: Readonly<Record<string, number>>) {
  let best: { key: string; score: number } | null = null
  for (const [key, score] of Object.entries(scores)) {
    if (!Number.isFinite(score) || score < 0 || score > 1)
      throw new RangeError('Invalid candidate probability')
    if (best === null || score > best.score || (score === best.score && key < best.key)) {
      best = { key, score }
    }
  }
  return best
}

/** Calibrate a single lower bound for story_choice from production-equivalent observations. */
export function evalStoryChoiceThresholds(
  promptVersionId: string,
  cases: readonly { id: string; expected_labels: readonly string[] }[],
  attempts: readonly Scores[],
  precisionFloor: number,
) {
  validatePrecisionFloor(precisionFloor)
  const labels = new Map(cases.map(row => [row.id, row.expected_labels]))
  const bins = new Map<number, { count: number; correct: number }>()
  let relevant = 0
  for (const attempt of attempts) {
    if (
      !attempt.is_production_equivalent ||
      attempt.prompt_version_id !== promptVersionId ||
      attempt.passed === null
    )
      continue
    const expectedLabels = labels.get(attempt.eval_case_id)
    if (!expectedLabels) throw new Error('Missing expected labels for eval attempt')
    if (expectedLabels.length !== 1) throw new Error('Invalid story choice expected labels')
    const expected = expectedLabels[0]!
    if (expected !== 'none') relevant++
    const top = topCandidate(attempt.candidate_scores)
    if (!top) continue
    // Selection is inclusive (`probability >= lower`), and `default_lower_threshold < default_upper_threshold <= 1`.
    const tick = Math.round(top.score * scale)
    const boundary = Math.min(scale - 1, tick - Number(tick / scale > top.score))
    if (boundary < 0) continue
    const bin = bins.get(boundary) ?? { count: 0, correct: 0 }
    bin.count++
    if (expected !== 'none' && top.key === expected) bin.correct++
    bins.set(boundary, bin)
  }
  let predicted = 0
  let correct = 0
  const lower: ThresholdPoint[] = [...bins.keys()]
    .toSorted((a, b) => b - a)
    .map(tick => {
      const bin = bins.get(tick)!
      predicted += bin.count
      correct += bin.correct
      return {
        threshold: tick / scale,
        predicted,
        correct,
        relevant,
        precision: correct / predicted,
        recall: relevant ? correct / relevant : 0,
        f1: (2 * correct) / (predicted + relevant),
      }
    })
  const best = bestThresholdPoint(lower, precisionFloor)
  return {
    lower,
    upper: [] as ThresholdPoint[],
    precisionFloor,
    suggestion: best ? { lower: best.threshold, upper: null } : null,
    reason: best ? null : ('insufficient_evidence' as const),
  }
}
