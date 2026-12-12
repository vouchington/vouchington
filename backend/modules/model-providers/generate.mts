import {
  type GenerateJsonRequest,
  type ModelCallResult,
  assertSupportedRequest as assertSupported,
  callAnthropicJson,
  callOpenAIJson,
} from '@vouchington/ai/providers'
import {
  createAnthropicMessage,
  openAIResponseCreator,
  type AnthropicDeps,
  type OpenAIDeps,
} from './clients.mts'
import { MODEL_PRICES } from './pricing-table.mts'
import { callGeminiJson } from './gemini.mts'
import { createGeminiApiClient, vertexGeminiClient } from './google-client.mts'
import type { ModelSelection } from './types.mts'

/** Models whose API rejects explicit sampling parameters, including their default values. */
const REJECTS_SAMPLING_PARAMETERS = new Set(['anthropic:claude-haiku-5-5'])

export type GenerateJsonOptions = {
  signal?: AbortSignal
  geminiApiKey?: string
  deps?: AnthropicDeps & OpenAIDeps & { geminiClient?: typeof vertexGeminiClient }
}

/** Rejects, before any request, what the selected model cannot take or has no price row for. */
export function assertSupportedRequest(
  selection: ModelSelection,
  request: Pick<GenerateJsonRequest<unknown>, 'temperature' | 'topP' | 'topK'>,
): void {
  assertSupported(selection, request, {
    prices: MODEL_PRICES,
    rejectsSamplingParameters: REJECTS_SAMPLING_PARAMETERS,
  })
}

/**
 * A single model call returning JSON validated against the request's schema, on whichever provider
 * the caller selected. Every billed-but-unusable answer is a `ModelProviderError` carrying its
 * billed response.
 */
/* no-mistakes: integration=anthropic */
/* no-mistakes: integration=openai */
export async function generateJson<T>(
  selection: ModelSelection,
  request: GenerateJsonRequest<T>,
  options: GenerateJsonOptions = {},
): Promise<ModelCallResult<T>> {
  assertSupportedRequest(selection, request)
  if (selection.provider === 'gemini') {
    return callGeminiJson(
      options.deps?.geminiClient ??
        (options.geminiApiKey === undefined
          ? vertexGeminiClient
          : createGeminiApiClient(options.geminiApiKey)),
      selection.model,
      request,
      options.signal,
    )
  }
  if (selection.provider === 'anthropic') {
    const createMessage = options.deps?.createMessage ?? createAnthropicMessage
    return callAnthropicJson(createMessage, selection.model, request, options.signal)
  }
  const create = openAIResponseCreator(options.deps)
  return callOpenAIJson(create, selection.model, 'direct', request)
}
