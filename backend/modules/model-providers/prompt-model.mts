import { isPricedModel } from './pricing.mts'
import type { ModelSelection } from './types.mts'

// Newest first within each family. Provider aliases are opaque, not sortable versions.
const releases = [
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
      isPricedModel(entry.provider, entry.model),
  )
  if (!release) throw new RangeError('No priced model for this prompt class and version')
  return { provider: release.provider, model: release.model }
}

// Structured decisions use a different transport from free-form generation.
export function resolveDecisionModel(modelClass: string, modelVersion: string | null) {
  const { provider, model } = resolvePromptModel(modelClass, modelVersion)
  if (provider !== 'openai') throw new RangeError('Unsupported structured decision model')
  return { modelName: model, modelProvider: provider }
}
