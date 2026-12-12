/** The model providers every model-backed agent can run on. */
export const MODEL_PROVIDERS = ['anthropic', 'openai', 'gemini'] as const
export type ModelProvider = (typeof MODEL_PROVIDERS)[number]

/** The `{ provider, model }` a caller passes to an agent entry point. */
export type ModelSelection = {
  provider: ModelProvider
  model: string
}
