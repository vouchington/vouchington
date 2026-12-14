import type { ScoreCriterion } from '@services/evals/cases'

export const DEFAULT_SCORE_CRITERIA: readonly ScoreCriterion[] = [
  { value: 0, description: 'does not apply' },
  { value: 1, description: 'applies' },
]

export function resolveScoreCriteria(candidate: {
  criteria?: readonly ScoreCriterion[]
}): readonly ScoreCriterion[] {
  if (candidate.criteria === undefined) return DEFAULT_SCORE_CRITERIA
  const items: readonly unknown[] = candidate.criteria
  if (items.length < 2) {
    throw new TypeError('Invalid score criteria')
  }
  const validated: ScoreCriterion[] = []
  for (const [index, item] of items.entries()) {
    const criterion = item as Partial<ScoreCriterion> | null
    const prev = index > 0 ? validated[index - 1]! : undefined
    if (
      !criterion ||
      typeof criterion !== 'object' ||
      typeof criterion.value !== 'number' ||
      !Number.isFinite(criterion.value) ||
      typeof criterion.description !== 'string' ||
      !criterion.description.trim() ||
      (prev !== undefined && criterion.value <= prev.value)
    ) {
      throw new TypeError('Invalid score criteria')
    }
    validated.push({ value: criterion.value, description: criterion.description })
  }
  return validated
}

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

export const choiceSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['choice', 'scores'],
  properties: {
    choice: { type: 'string' },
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

export const scoreSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['scores'],
  properties: {
    scores: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'score'],
        properties: { key: { type: 'string' }, score: { type: 'number' } },
      },
    },
  },
}
