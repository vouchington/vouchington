import type { QueryExecutor } from '@data-stores/psql'
import { DynamicConfig } from '@data-stores/valkey'
import { readSavedDynamicConfigFields } from '@data-stores/valkey-core/saved-dynamic-config'

const DEFAULT_AI_GENERATED_CONFIDENCE_THRESHOLD = 0.95

const DEFAULTS = {
  ai_generated_confidence_threshold: DEFAULT_AI_GENERATED_CONFIDENCE_THRESHOLD,
}

export const moderationConfig = new DynamicConfig({
  key: 'moderation-config',
  fieldTypes: {
    ai_generated_confidence_threshold: 'number',
  },
  defaultFields: DEFAULTS,
})

export function getAiGeneratedConfidenceThreshold(): number {
  return normalizeAiGeneratedConfidenceThreshold(
    moderationConfig.getFields().ai_generated_confidence_threshold,
  )
}

export async function getFreshAiGeneratedConfidenceThreshold(
  query?: QueryExecutor,
  config: Pick<typeof moderationConfig, 'key'> = moderationConfig,
): Promise<number> {
  const saved = await readSavedDynamicConfigFields(config.key, query)
  return normalizeAiGeneratedConfidenceThreshold(saved.ai_generated_confidence_threshold)
}

function normalizeAiGeneratedConfidenceThreshold(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1) {
    return value
  }
  return DEFAULT_AI_GENERATED_CONFIDENCE_THRESHOLD
}
