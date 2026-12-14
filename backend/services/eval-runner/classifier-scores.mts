import { classifierChoiceKey } from '@agents/classifiers/safe-content'
import { decodeAnswer } from '@vouchington/ai/structured-decisions'
import { DEFAULT_SCORE_CRITERIA, resolveScoreCriteria } from './classifier-schemas.mts'
import type { EvalSnapshot } from './render.mts'

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : null
}

function readScoresField(value: unknown, message: string): unknown[] {
  const scores = asRecord(value)?.scores
  if (!Array.isArray(scores)) throw new TypeError(message)
  return scores as unknown[]
}

function readCandidateKey(
  item: unknown,
  candidates: ReadonlySet<string>,
  seen: ReadonlySet<string>,
  allowNone = false,
): { id: string; entry: Record<string, unknown> } {
  const entry = asRecord(item)
  if (typeof entry?.key !== 'string') throw new TypeError('Invalid classifier score')
  const id = classifierChoiceKey(entry.key)
  const valid = (allowNone && id === 'none') || candidates.size === 0 || candidates.has(id)
  if (!valid || seen.has(id)) throw new TypeError('Unexpected classifier candidate')
  return { id, entry }
}

function validateProbability(id: string, probability: unknown): number {
  const answer = decodeAnswer(
    { type: 'noul', noul: probability },
    { id, type: 'noul', question: id },
    id,
  )
  if (answer.type !== 'noul') throw new TypeError('Invalid classifier answer')
  return answer.probability
}

function readProbabilityEntries(
  items: unknown[],
  candidates: ReadonlySet<string>,
  allowNone: boolean,
) {
  const seen = new Set<string>()
  const scores = new Map<string, number>()
  let noneProbability: number | undefined
  for (const item of items) {
    const { id, entry } = readCandidateKey(item, candidates, seen, allowNone)
    if (!('probability' in entry)) throw new TypeError('Invalid classifier score')
    seen.add(id)
    const probability = validateProbability(id, entry.probability)
    if (allowNone && id === 'none') noneProbability = probability
    else scores.set(id, probability)
  }
  return { scores, noneProbability }
}

export function readScores(value: unknown, snapshot: EvalSnapshot) {
  const items = readScoresField(value, 'Missing classifier scores')
  const candidates = new Set(snapshot.candidate_snapshot.map(candidate => candidate.key))
  const { scores } = readProbabilityEntries(items, candidates, false)
  if (candidates.size > 0 && candidates.size !== scores.size)
    throw new TypeError('Incomplete classifier scores')
  return Object.fromEntries(scores)
}

export function readChoiceOutput(value: unknown, snapshot: EvalSnapshot) {
  const candidates = new Set(snapshot.candidate_snapshot.map(candidate => candidate.key))
  if (!candidates.size || candidates.has('none'))
    throw new TypeError('Invalid choice classifier candidates')
  const record = asRecord(value)
  if (typeof record?.choice !== 'string' || !Array.isArray(record.scores))
    throw new TypeError('Invalid choice classifier output')
  const choice = classifierChoiceKey(record.choice)
  if (choice !== 'none' && !candidates.has(choice))
    throw new TypeError('Unexpected choice selection')
  const { scores, noneProbability } = readProbabilityEntries(
    record.scores as unknown[],
    candidates,
    true,
  )
  if (scores.size !== candidates.size || noneProbability === undefined)
    throw new TypeError('Incomplete choice classifier scores')
  return {
    choice,
    candidate_scores: Object.fromEntries(scores),
    none_probability: noneProbability,
  }
}

export function readScoreOutput(value: unknown, snapshot: EvalSnapshot) {
  const items = readScoresField(value, 'Missing classifier scores')
  const criteriaByKey = new Map(
    snapshot.candidate_snapshot.map(candidate => [candidate.key, resolveScoreCriteria(candidate)]),
  )
  const candidates = new Set(criteriaByKey.keys())
  const seen = new Set<string>()
  const rawScores = new Map<string, number>()
  const normalizedScores = new Map<string, number>()
  for (const item of items) {
    const { id, entry } = readCandidateKey(item, candidates, seen)
    const rawScore = entry.score
    if (typeof rawScore !== 'number' || !Number.isFinite(rawScore))
      throw new TypeError('Invalid classifier score')
    const criteria = criteriaByKey.get(id) ?? DEFAULT_SCORE_CRITERIA
    const min = criteria[0]!.value
    const max = criteria.at(-1)!.value
    if (rawScore < min || rawScore > max) throw new TypeError('Classifier score out of range')
    seen.add(id)
    rawScores.set(id, rawScore)
    normalizedScores.set(id, (rawScore - min) / (max - min))
  }
  if (candidates.size > 0 && candidates.size !== normalizedScores.size)
    throw new TypeError('Incomplete classifier scores')
  return {
    candidate_scores: Object.fromEntries(normalizedScores),
    raw_scores: Object.fromEntries(rawScores),
  }
}
