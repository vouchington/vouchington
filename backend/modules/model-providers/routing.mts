import { resolvePromptModel } from './prompt-model.mts'
import { getPricedModels, isPricedModel } from './pricing.mts'
import { MODEL_PROVIDERS, type ModelProvider, type ModelSelection } from './types.mts'

export const PROMPT_SERVICE_SLUGS = ['autotagger-agent', 'story-post'] as const
export type PromptServiceSlug = (typeof PROMPT_SERVICE_SLUGS)[number]

export const DIRECT_SERVICE_SLUGS = [
  'appeal-resolution',
  'chat-generate-title',
  'copyright-appeal-recommendation',
  'copyright-email-intake',
  'copyright-form-screening',
  'copyright-submission-guidance',
  'dispute-resolution',
  'report-judgement',
] as const
export const MODEL_SERVICE_SLUGS = [...DIRECT_SERVICE_SLUGS, ...PROMPT_SERVICE_SLUGS] as const
export type DirectServiceSlug = (typeof DIRECT_SERVICE_SLUGS)[number]
type ModelServiceSlug = (typeof MODEL_SERVICE_SLUGS)[number]

/** Direct routes default to Haiku. Versioned agents inherit their prompt model. */
export const DEFAULT_MODEL_SELECTION: Readonly<ModelSelection> = resolvePromptModel(
  'claude/haiku',
  '5.5',
)

function fieldPrefix(slug: ModelServiceSlug): string {
  return slug.replaceAll('-', '_')
}

export function providerFieldName(slug: DirectServiceSlug): string {
  return `${fieldPrefix(slug)}_provider`
}

export function modelFieldName(slug: DirectServiceSlug): string {
  return `${fieldPrefix(slug)}_model`
}

export function promptModelFields(slug: PromptServiceSlug) {
  const prefix = fieldPrefix(slug)
  return { modelClass: `${prefix}_model_class`, modelVersion: `${prefix}_model_version` }
}

/** An override replaces the entire pair, so a different class never inherits the revision pin. */
export function resolvePromptOverride(slug: PromptServiceSlug, fields: Record<string, unknown>) {
  const names = promptModelFields(slug)
  const family = fields[names.modelClass]
  const version = fields[names.modelVersion]
  if (typeof family !== 'string' || typeof version !== 'string')
    throw new RangeError('Model class and version must be strings')
  if (!family.trim() && !version.trim()) return null
  if (!family.trim()) throw new RangeError('A version requires a model class')
  return resolvePromptModel(family.trim(), version)
}

function isProvider(value: unknown): value is ModelProvider {
  return MODEL_PROVIDERS.includes(value as ModelProvider)
}

/**
 * Why a `{ provider, model }` cannot be saved, or null when it can. The model must belong to its
 * provider and have a price row so the configured model can be estimated before spend.
 */
export function describeInvalidModelSelection(provider: unknown, model: unknown): string | null {
  if (!isProvider(provider)) return `provider must be one of ${MODEL_PROVIDERS.join(', ')}`
  if (typeof model !== 'string' || !isPricedModel(provider, model))
    return `model must be a priced ${provider} model (${getPricedModels(provider).join(', ')})`
  return null
}
