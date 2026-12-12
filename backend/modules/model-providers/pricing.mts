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
