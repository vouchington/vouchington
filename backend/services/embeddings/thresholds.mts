import { DynamicConfig } from '@data-stores/valkey'

const defaultFields = {
  story_distance: 0.35,
  topic_distance: 0.75,
  search_distance: 0.75,
  spam_similarity: 0.99,
  ban_evasion_similarity: 0.95,
}

export const embeddingThresholdsConfig = new DynamicConfig({
  key: 'embedding-thresholds',
  fieldTypes: {
    story_distance: 'number',
    topic_distance: 'number',
    search_distance: 'number',
    spam_similarity: 'number',
    ban_evasion_similarity: 'number',
  },
  defaultFields,
})

export const distanceBounds = { minValue: 0, maxValue: 2 }
export const similarityBounds = { minValue: 0, maxValue: 1 }

export function getEmbeddingThreshold(field: keyof typeof defaultFields): number {
  const value = embeddingThresholdsConfig.fields.get(field)
  const bounds = field.endsWith('_distance') ? distanceBounds : similarityBounds
  return typeof value === 'number' && value >= bounds.minValue && value <= bounds.maxValue
    ? value
    : defaultFields[field]
}
