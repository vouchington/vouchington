import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  content_hash_lookback_days: 30,
  embeddings_similarity_lookback_days: 30,
  embeddings_similarity_max_scan_tuples: 20000,
}

/** Bound the post-id lookback and the iterative HNSW scan independently. */
export const spamDetectionWorkMaxValues = {
  content_hash_lookback_days: 365,
  embeddings_similarity_lookback_days: 90,
  embeddings_similarity_max_scan_tuples: 40000,
}

export const spamDetectionWorkConfig = new DynamicConfig({
  key: 'spam-detection-work-config',
  fieldTypes: {
    content_hash_lookback_days: 'number',
    embeddings_similarity_lookback_days: 'number',
    embeddings_similarity_max_scan_tuples: 'number',
  },
  defaultFields,
})

export function getSpamDetectionWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(spamDetectionWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: spamDetectionWorkMaxValues[field],
  })
}
