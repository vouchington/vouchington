import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import { MODEL_PRICES } from './pricing-table.mts'
import { isPricedModel } from './pricing.mts'
import type { ModelSelection } from './types.mts'

// Newest first within each family. Provider aliases are opaque, not sortable versions.
const releases = [
  { family: 'gemini/decision', version: '2', provider: 'gemini', model: GEMINI_DECISION_MODEL },
  { family: 'gemini/flash', version: '3.5', provider: 'gemini', model: 'gemini-3.5-flash' },
  { family: 'claude/haiku', version: '5.5', provider: 'anthropic', model: 'claude-haiku-5-5' },
  { family: 'openai/luna', version: '6', provider: 'openai', model: 'gpt-6-luna' },
] as const

export function resolvePromptModel(
  modelClass: string,
  modelVersion: string | null,
): ModelSelection {
  const pin = modelVersion?.trim()
  const release = releases.find(
    entry =>
      entry.family === modelClass &&
      (!pin || entry.version === pin) &&
      (entry.family === 'gemini/decision'
        ? MODEL_PRICES.gemini[entry.model]['gemini-api'].length > 0
        : isPricedModel(entry.provider, entry.model)),
  )
  if (!release) throw new RangeError('No priced model for this prompt class and version')
  return { provider: release.provider, model: release.model }
}

export function resolveTextPromptModel(modelClass: string, modelVersion: string | null) {
  const selection = resolvePromptModel(modelClass, modelVersion)
  if (selection.model === GEMINI_DECISION_MODEL) throw new RangeError('Unsupported text model')
  return selection
}

// Structured decisions use a different transport from free-form generation.
export function resolveDecisionModel(modelClass: string, modelVersion: string | null) {
  const { provider, model } = resolvePromptModel(modelClass, modelVersion)
  if (provider !== 'openai' && !(provider === 'gemini' && model === GEMINI_DECISION_MODEL))
    throw new RangeError('Unsupported structured decision model')
  return { modelName: model, modelProvider: provider }
}
