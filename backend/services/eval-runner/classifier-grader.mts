import type { ClassifierEvalPrimitive } from '@services/evals/admission-classifiers'
import { boundsForCandidate } from '@services/evals/bounds'
import type { EffectiveBounds } from '@services/evals/run-types'
import { readChoiceOutput, readScoreOutput, readScores } from './classifier-scores.mts'
import type { EvalSnapshot } from './render.mts'

export function gradeClassifierOutput(
  primitive: ClassifierEvalPrimitive,
  snapshot: EvalSnapshot,
  value: unknown,
  bounds: EffectiveBounds,
): {
  passed: boolean
  candidate_scores: Record<string, number>
  detail: Record<string, unknown>
} {
  if (primitive === 'choice') {
    if (snapshot.expected_labels.length > 1) {
      throw new TypeError('Choice classifier expects at most one label')
    }
    const expectedChoice = snapshot.expected_labels[0] ?? 'none'
    const candidateKeys = new Set(snapshot.candidate_snapshot.map(candidate => candidate.key))
    if (expectedChoice !== 'none' && !candidateKeys.has(expectedChoice)) {
      throw new TypeError('Expected choice label missing from candidates')
    }
    const { choice, candidate_scores, none_probability } = readChoiceOutput(value, snapshot)
    return {
      passed: choice === expectedChoice,
      candidate_scores,
      detail: {
        primitive: 'choice',
        expected: expectedChoice,
        selected: choice,
        bounds,
        ...(none_probability !== undefined ? { none_probability } : {}),
      },
    }
  }

  let candidate_scores: Record<string, number>
  let raw_scores: Record<string, number> | undefined
  if (primitive === 'score') {
    const parsed = readScoreOutput(value, snapshot)
    candidate_scores = parsed.candidate_scores
    raw_scores = parsed.raw_scores
  } else {
    candidate_scores = readScores(value, snapshot)
  }

  const expected = new Set(snapshot.expected_labels)
  const candidates = new Map(
    snapshot.candidate_snapshot.map(candidate => [candidate.key, candidate]),
  )
  const selected: string[] = []
  const rejected: string[] = []
  const neutral: string[] = []
  const missed: string[] = []
  const unexpected: string[] = []

  for (const [key, score] of Object.entries(candidate_scores)) {
    const { lower, upper } = boundsForCandidate(bounds, key, candidates.get(key)?.candidateId)
    const isExpected = expected.has(key)
    const bands = candidates.get(key)?.acceptableBands
    // An edited binary label supersedes the original golden's polarity.
    const golden = bands?.includes('at-or-above-upper') === isExpected ? bands : undefined
    if (golden ? score >= upper : score > upper) {
      selected.push(key)
      if (!isExpected) unexpected.push(key)
    } else if (score < lower) {
      rejected.push(key)
      if (isExpected) missed.push(key)
    } else {
      neutral.push(key)
      if (golden?.includes('between')) continue
      if (isExpected) missed.push(key)
      else unexpected.push(key)
    }
  }

  for (const label of expected) {
    if (!Object.hasOwn(candidate_scores, label)) missed.push(label)
  }

  return {
    passed: missed.length === 0 && unexpected.length === 0,
    candidate_scores,
    detail: {
      primitive,
      bounds,
      selected,
      rejected,
      neutral,
      missed,
      unexpected,
      ...(raw_scores ? { raw_scores } : {}),
    },
  }
}
