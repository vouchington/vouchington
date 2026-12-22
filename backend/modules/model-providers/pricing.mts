import { GEMINI_DECISION_MODEL } from '@modules/structured-decisions/openrouter'
import {
  getPricedModels as getPricedModelsIn,
  isPricedModel as isPricedModelIn,
} from '@vouchington/ai/providers'
import { MODEL_PRICES } from './pricing-table.mts'
import type { ModelProvider } from './types.mts'

const vertexModels = Object.entries(MODEL_PRICES.gemini).flatMap(([model, tiers]) =>
  'standard' in tiers ? [model] : [],
)

/** The platform model aliases that have a price row, per provider. A model without one cannot be selected. */
export function getPricedModels(provider: ModelProvider): readonly string[] {
  if (provider === 'gemini') return vertexModels
  return getPricedModelsIn(MODEL_PRICES, provider)
}

export function isPricedModel(provider: ModelProvider, model: string): boolean {
  if (provider === 'gemini') return vertexModels.includes(model)
  return isPricedModelIn(MODEL_PRICES, provider, model)
}

// USD per input token, https://openrouter.ai/api/v1/models?output_modalities=decisions (2026-12-15).
const openRouterInputRates = new Map([
  ['openai/gpt-6-luna-decisions', 0.0000001],
  [`google/${GEMINI_DECISION_MODEL}`, 0.0000001],
  ['typesafe/jev-1.13', 0.000000042],
  ['typesafe/jev-1.14', 0.000000042],
])
export function openRouterDecisionCost(model: string, inputTokens: number) {
  const rate = openRouterInputRates.get(model)
  return rate === undefined ? undefined : inputTokens * rate
}
