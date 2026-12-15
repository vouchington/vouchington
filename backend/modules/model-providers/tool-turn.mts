import {
  type ToolTurnRequest,
  type ToolTurnResult,
  callAnthropicToolTurn,
  callOpenAIToolTurn,
} from '@vouchington/ai/providers'
import {
  createAnthropicMessage,
  openAIResponseCreator,
  type AnthropicDeps,
  type OpenAIDeps,
} from './clients.mts'
import { getAnthropicClient } from './anthropic-client.mts'
import { getOpenAIClient } from '@modules/openai-utils/client'
import { assertPersonalCredential, assertSupportedRequest } from './generate.mts'
import { callGeminiToolTurn } from './gemini.mts'
import { createGeminiApiClient, vertexGeminiClient } from './google-client.mts'
import type { ModelSelection } from './types.mts'

export type GenerateToolTurnOptions = {
  apiKey?: string
  signal?: AbortSignal
  geminiApiKey?: string
  deps?: AnthropicDeps & OpenAIDeps & { geminiClient?: typeof vertexGeminiClient }
}

/**
 * One turn of a tool-using agent on whichever provider the caller selected. Anthropic turns let the
 * model choose (`tool_choice: auto`, so Haiku 5.5 can think), and a completed turn may return no
 * tool calls: the caller must handle an empty `toolCalls`. OpenAI turns still require a call. A
 * billed turn that cannot be used is a `ModelProviderError` carrying its billed response.
 */
/* no-mistakes: integration=anthropic */
/* no-mistakes: integration=openai */
export async function generateToolTurn(
  selection: ModelSelection,
  request: ToolTurnRequest,
  options: GenerateToolTurnOptions = {},
): Promise<ToolTurnResult> {
  assertPersonalCredential(options.apiKey)
  assertPersonalCredential(options.geminiApiKey)
  if (selection.provider === 'gemini' && options.apiKey !== undefined)
    throw new TypeError('Use Gemini credentials for Gemini')
  const userKey = options.geminiApiKey !== undefined
  assertSupportedRequest(selection, {}, userKey)
  if (selection.provider === 'gemini') {
    return callGeminiToolTurn(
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
      return callAnthropicToolTurn(
        (params, opts) => client.messages.create(params, opts),
        selection.model,
        request,
        options.signal,
      )
    }
    const createMessage = options.deps?.createMessage ?? createAnthropicMessage
    return callAnthropicToolTurn(createMessage, selection.model, request, options.signal)
  }
  if (options.apiKey !== undefined) {
    const client = getOpenAIClient(options.apiKey)
    return callOpenAIToolTurn(
      (params, opts) =>
        client.responses.create({ ...params, store: false }, { ...opts, signal: options.signal }),
      selection.model,
      'direct',
      request,
      options.signal,
    )
  }
  const create = openAIResponseCreator(options.deps)
  return callOpenAIToolTurn(create, selection.model, 'direct', request, options.signal)
}
