import type { ScoreCriterion } from '@services/evals/case-candidates'

export const DEFAULT_SCORE_CRITERIA: readonly ScoreCriterion[] = [
  { value: 0, description: 'does not apply' },
  { value: 1, description: 'applies' },
]

export function resolveScoreCriteria(candidate: {
  criteria?: readonly ScoreCriterion[]
}): readonly ScoreCriterion[] {
  if (candidate.criteria === undefined) return DEFAULT_SCORE_CRITERIA
  const items: readonly unknown[] = candidate.criteria
  if (!Array.isArray(items) || items.length < 2) {
    throw new TypeError('Invalid score criteria')
  }
  const seenDescriptions = new Set<string>()
  const validated: ScoreCriterion[] = []
  for (const [index, item] of items.entries()) {
    const criterion = item as Partial<ScoreCriterion> | null
    if (
      !criterion ||
      typeof criterion !== 'object' ||
      criterion.value !== index ||
      typeof criterion.description !== 'string' ||
      !criterion.description.trim() ||
      seenDescriptions.has(criterion.description)
    ) {
      throw new TypeError('Invalid score criteria')
    }
    seenDescriptions.add(criterion.description)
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
