import {
  ModelProviderError,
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
import { isPricedModel } from './pricing.mts'
import { getOpenAIClient } from '@modules/openai-utils/client'
import { getAnthropicClient } from './anthropic-client.mts'
import { MODEL_PRICES } from './pricing-table.mts'
import { callGeminiJson } from './gemini.mts'
import { createGeminiApiClient, vertexGeminiClient } from './google-client.mts'
import type { ModelSelection } from './types.mts'

/** Models whose API rejects explicit sampling parameters, including their default values. */
const REJECTS_SAMPLING_PARAMETERS = new Set(['anthropic:claude-haiku-5-5'])

export function assertPersonalCredential(key?: string) {
  if (key !== undefined && !key.trim())
    throw new ModelProviderError('client-unavailable', 'Missing personal credential.', {
      retryClass: 'permanent',
    })
}

export type GenerateJsonOptions = {
  apiKey?: string
  signal?: AbortSignal
  geminiApiKey?: string
  deps?: AnthropicDeps & OpenAIDeps & { geminiClient?: typeof vertexGeminiClient }
}

/** Rejects, before any request, what the selected model cannot take or has no price row for. */
export function assertSupportedRequest(
  selection: ModelSelection,
  request: Pick<GenerateJsonRequest<unknown>, 'temperature' | 'topP' | 'topK'>,
  userKey = false,
): void {
  if (userKey && selection.provider !== 'gemini')
    throw new ModelProviderError(
      'invalid-request',
      'Gemini credentials require a Gemini selection.',
      { retryClass: 'permanent' },
    )
  if (selection.provider === 'gemini' && !userKey && !isPricedModel('gemini', selection.model))
    throw new ModelProviderError('unsupported-parameter', 'Model unavailable on Vertex US.', {
      retryClass: 'permanent',
    })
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
  assertPersonalCredential(options.apiKey)
  assertPersonalCredential(options.geminiApiKey)
  if (selection.provider === 'gemini' && options.apiKey !== undefined)
    throw new ModelProviderError('invalid-request', 'Use Gemini credentials for Gemini.', {
      retryClass: 'permanent',
    })
  const userKey = options.geminiApiKey !== undefined
  assertSupportedRequest(selection, request, userKey)
  if (selection.provider === 'gemini') {
    return callGeminiJson(
      options.deps?.geminiClient ??
        (options.geminiApiKey === undefined
          ? vertexGeminiClient
          : createGeminiApiClient(options.geminiApiKey)),
      selection.model,
      request,
      userKey ? 'gemini-api' : 'standard',
      options.signal,
    )
  }
  if (selection.provider === 'anthropic') {
    if (options.apiKey !== undefined) {
      const client = getAnthropicClient(options.apiKey)
      return callAnthropicJson(
        (params, opts) => client.messages.create(params, opts),
        selection.model,
        request,
        options.signal,
      )
    }
    const createMessage = options.deps?.createMessage ?? createAnthropicMessage
    return callAnthropicJson(createMessage, selection.model, request, options.signal)
  }
  if (options.apiKey !== undefined) {
    // A pilot on a personal key has no platform background response to recover or cancel.
    const client = getOpenAIClient(options.apiKey)
    return callOpenAIJson(
      (params, opts) =>
        client.responses.create({ ...params, store: false }, { ...opts, signal: options.signal }),
      selection.model,
      'direct',
      request,
    )
  }
  const create = openAIResponseCreator(options.deps)
  const createWithSignal: typeof create = options.signal
    ? (params, opts) => create(params, { ...opts, signal: options.signal })
    : create
  return callOpenAIJson(createWithSignal, selection.model, 'direct', request)
}
