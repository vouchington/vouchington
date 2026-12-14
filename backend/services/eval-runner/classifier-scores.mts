import { classifierChoiceKey } from '@agents/classifiers/safe-content'
import { decodeAnswer } from '@vouchington/ai/structured-decisions'
import type { EvalSnapshot } from './render.mts'
export const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['scores'],
  properties: {
    scores: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'probability'],
        properties: { key: { type: 'string' }, probability: { type: 'number' } },
      },
    },
  },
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
    const answer = decodeAnswer(
      { type: 'noul', noul: item.probability },
      { id, type: 'noul', question: id },
      id,
    )
    if (answer.type !== 'noul') throw new TypeError('Invalid classifier answer')
    scores.set(id, answer.probability)
  }
  if (candidates.size > 0 && candidates.size !== scores.size)
    throw new TypeError('Incomplete classifier scores')
  return Object.fromEntries(scores)
}
