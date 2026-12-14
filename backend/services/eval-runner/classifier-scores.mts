import { classifierChoiceKey } from '@agents/classifiers/safe-content'
import { decodeAnswer } from '@vouchington/ai/structured-decisions'
import { DEFAULT_SCORE_CRITERIA, resolveScoreCriteria } from './classifier-schemas.mts'
import type { EvalSnapshot } from './render.mts'

function validateProbability(id: string, probability: unknown): number {
  const answer = decodeAnswer(
    { type: 'noul', noul: probability },
    { id, type: 'noul', question: id },
    id,
  )
  if (answer.type !== 'noul') throw new TypeError('Invalid classifier answer')
  return answer.probability
}

export function readScores(value: unknown, snapshot: EvalSnapshot) {
  if (!value || typeof value !== 'object' || !('scores' in value) || !Array.isArray(value.scores))
    throw new TypeError('Missing classifier scores')
  const candidates = new Set(snapshot.candidate_snapshot.map(candidate => candidate.key))
  const scores = new Map<string, number>()
  for (const item of value.scores as unknown[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      !('key' in item) ||
      typeof item.key !== 'string' ||
      !('probability' in item)
    )
      throw new TypeError('Invalid classifier score')
    const id = classifierChoiceKey(item.key)
    if (scores.has(id) || (candidates.size > 0 && !candidates.has(id)))
      throw new TypeError('Unexpected classifier candidate')
    scores.set(id, validateProbability(id, item.probability))
  }
  if (candidates.size > 0 && candidates.size !== scores.size)
    throw new TypeError('Incomplete classifier scores')
  return Object.fromEntries(scores)
}

export function readChoiceOutput(value: unknown, snapshot: EvalSnapshot) {
  const candidates = new Set(snapshot.candidate_snapshot.map(candidate => candidate.key))
  if (!candidates.size || candidates.has('none')) {
    throw new TypeError('Invalid choice classifier candidates')
  }
  if (
    !value ||
    typeof value !== 'object' ||
    !('choice' in value) ||
    typeof value.choice !== 'string' ||
    !('scores' in value) ||
    !Array.isArray(value.scores)
  ) {
    throw new TypeError('Invalid choice classifier output')
  }
  const choice = classifierChoiceKey(value.choice)
  if (choice !== 'none' && !candidates.has(choice)) {
    throw new TypeError('Unexpected choice selection')
  }
  const seen = new Set<string>()
  const scores = new Map<string, number>()
  let noneProbability: number | undefined
  for (const item of value.scores as unknown[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      !('key' in item) ||
      typeof item.key !== 'string' ||
      !('probability' in item)
    ) {
      throw new TypeError('Invalid choice classifier score')
    }
    const id = classifierChoiceKey(item.key)
    if (seen.has(id) || (id !== 'none' && !candidates.has(id))) {
      throw new TypeError('Unexpected choice classifier candidate')
    }
    seen.add(id)
    const probability = validateProbability(id, item.probability)
    if (id === 'none') noneProbability = probability
    else scores.set(id, probability)
  }
  if (scores.size !== candidates.size || noneProbability === undefined) {
    throw new TypeError('Incomplete choice classifier scores')
  }
  return {
    choice,
    candidate_scores: Object.fromEntries(scores),
    none_probability: noneProbability,
  }
}

export function readScoreOutput(value: unknown, snapshot: EvalSnapshot) {
  if (!value || typeof value !== 'object' || !('scores' in value) || !Array.isArray(value.scores)) {
    throw new TypeError('Missing classifier scores')
  }
  const criteriaByKey = new Map(
    snapshot.candidate_snapshot.map(candidate => [candidate.key, resolveScoreCriteria(candidate)]),
  )
  const rawScores = new Map<string, number>()
  const normalizedScores = new Map<string, number>()
  for (const item of value.scores as unknown[]) {
    if (
      !item ||
      typeof item !== 'object' ||
      !('key' in item) ||
      typeof item.key !== 'string' ||
      !('score' in item) ||
      typeof item.score !== 'number' ||
      !Number.isFinite(item.score)
    ) {
      throw new TypeError('Invalid classifier score')
    }
    const id = classifierChoiceKey(item.key)
    if (rawScores.has(id) || (criteriaByKey.size > 0 && !criteriaByKey.has(id))) {
      throw new TypeError('Unexpected classifier candidate')
    }
    const criteria = criteriaByKey.get(id) ?? DEFAULT_SCORE_CRITERIA
    const min = criteria[0]!.value
    const max = criteria.at(-1)!.value
    if (item.score < min || item.score > max) {
      throw new TypeError('Classifier score out of range')
    }
    rawScores.set(id, item.score)
    normalizedScores.set(id, min === 0 && max === 1 ? item.score : (item.score - min) / (max - min))
  }
  if (criteriaByKey.size > 0 && criteriaByKey.size !== normalizedScores.size) {
    throw new TypeError('Incomplete classifier scores')
  }
  return {
    candidate_scores: Object.fromEntries(normalizedScores),
    raw_scores: Object.fromEntries(rawScores),
  }
}
