import type { Attempt, Run } from './run-types.mts'

// Classifiers store four decimal places. At equality the vote is neutral.
const scale = 10_000

export type ThresholdPoint = {
  threshold: number
  predicted: number
  correct: number
  relevant: number
  precision: number
  recall: number
  f1: number
}

type LabelledScore = { score: number; positive: boolean }

export function validatePrecisionFloor(precisionFloor: number) {
  if (!Number.isFinite(precisionFloor) || precisionFloor < 0 || precisionFloor > 1) {
    throw new RangeError('Expected a precision floor between zero and one')
  }
}

function curve(rows: LabelledScore[], side: 'lower' | 'upper'): ThresholdPoint[] {
  const lower = side === 'lower'
  const bins = new Map<number, { count: number; correct: number }>()
  let relevant = 0
  for (const { score, positive } of rows) {
    const correct = lower ? !positive : positive
    if (correct) relevant++
    // First representable threshold at which this score makes a strict vote.
    const tick = Math.round(score * scale)
    const boundary = lower
      ? tick + Number(tick / scale <= score)
      : tick - Number(tick / scale >= score)
    if (boundary < 0 || boundary > scale) continue
    const bin = bins.get(boundary) ?? { count: 0, correct: 0 }
    bin.count++
    if (correct) bin.correct++
    bins.set(boundary, bin)
  }
  let predicted = 0
  let correct = 0
  return [...bins.keys()]
    .toSorted((a, b) => (lower ? a - b : b - a))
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
}

// Curves run from strictest to most permissive, so an F1 tie keeps the stricter bound.
export function bestThresholdPoint(points: readonly ThresholdPoint[], floor: number) {
  let best: ThresholdPoint | null = null
  for (const point of points) {
    if (point.correct === 0 || point.precision < floor) continue
    if (best === null || point.f1 > best.f1) best = point
  }
  return best
}

type Scores = Pick<Attempt, 'candidate_scores' | 'eval_case_id' | 'passed' | 'prompt_version_id'> &
  Pick<Run['arms'][number], 'is_production_equivalent'>

/** Calibrate only from graded observations on production-equivalent arms. The caller supplies the set's precision floor. */
export function evalThresholds(
  promptVersionId: string,
  cases: readonly { id: string; expected_labels: readonly string[] }[],
  attempts: readonly Scores[],
  precisionFloor: number,
  options?: { candidateKey?: string },
) {
  validatePrecisionFloor(precisionFloor)
  const labels = new Map(cases.map(row => [row.id, new Set(row.expected_labels)]))
  const rows: LabelledScore[] = []
  for (const attempt of attempts) {
    if (
      !attempt.is_production_equivalent ||
      attempt.prompt_version_id !== promptVersionId ||
      attempt.passed === null
    )
      continue
    const expected = labels.get(attempt.eval_case_id)
    if (!expected) throw new Error('Missing expected labels for eval attempt')
    for (const [key, score] of Object.entries(attempt.candidate_scores)) {
      if (options?.candidateKey !== undefined && key !== options.candidateKey) continue
      if (!Number.isFinite(score) || score < 0 || score > 1)
        throw new RangeError('Invalid candidate probability')
      rows.push({ score, positive: expected.has(key) })
    }
  }
  const lower = curve(rows, 'lower')
  const upper = curve(rows, 'upper')
  const curves = { lower, upper, precisionFloor }
  const negative = bestThresholdPoint(lower, precisionFloor)
  const positive = bestThresholdPoint(upper, precisionFloor)
  if (!negative || !positive) {
    return { ...curves, suggestion: null, reason: 'insufficient_evidence' as const }
  }
  if (negative.threshold >= positive.threshold) {
    return {
      ...curves,
      suggestion: null,
      reason: 'bounds_cross' as const,
      message: 'The bounds cross at this precision floor.',
    }
  }
  return {
    ...curves,
    suggestion: { lower: negative.threshold, upper: positive.threshold },
    reason: null,
  }
}

// Early stopping can reduce repetitions. Every planned case still needs an observation.
export function incompleteThresholdSample(
  planned: number,
  rows: readonly { eval_case_id: string }[],
  precisionFloor: number,
) {
  if (new Set(rows.map(row => row.eval_case_id)).size >= planned) return null
  return {
    lower: [],
    upper: [],
    precisionFloor,
    suggestion: null,
    reason: 'incomplete_sample' as const,
  }
}
