import {
  ModelProviderError,
  parseSchemaValidJson,
  unusable,
  type GenerateJsonRequest,
  type ModelCallResult,
  type ToolTurnRequest,
  type ToolTurnResult,
} from '@vouchington/ai/providers'
import { parseAnswer } from './gemini-answer.mts'
import type { GeminiClient } from './google-client.mts'

function generationConfig({
  maxOutputTokens,
  effort,
}: Pick<ToolTurnRequest, 'maxOutputTokens' | 'effort'>) {
  return {
    maxOutputTokens,
    ...(effort ? { thinkingConfig: { thinkingLevel: effort.toUpperCase() } } : {}),
  }
}

export function geminiJsonRequest<T>(request: GenerateJsonRequest<T>) {
  return {
    systemInstruction: { parts: [{ text: request.instructions }] },
    contents: [{ role: 'user', parts: [{ text: request.input }] }],
    generationConfig: {
      ...generationConfig(request),
      responseMimeType: 'application/json',
      responseJsonSchema: request.schema,
      temperature: request.temperature,
      topP: request.topP,
      topK: request.topK,
    },
  }
}

export function parseGeminiJson<T>(
  model: string,
  request: GenerateJsonRequest<T>,
  response: unknown,
  tier: 'standard' | 'batch' | 'gemini-api' = 'standard',
): ModelCallResult<T> {
  const { billed, text, toolCalls } = parseAnswer(model, response, tier)
  if (toolCalls.length)
    throw unusable('invalid-response', 'Unexpected Gemini function call.', billed)
  try {
    return { ...billed, output: parseSchemaValidJson(text, request) }
  } catch (err) {
    throw unusable('invalid-response', 'Gemini output failed validation.', billed, err)
  }
}

export async function callGeminiJson<T>(
  client: GeminiClient,
  model: string,
  request: GenerateJsonRequest<T>,
  tier: 'standard' | 'gemini-api',
  signal?: AbortSignal,
): Promise<ModelCallResult<T>> {
  return parseGeminiJson(
    model,
    request,
    await client(model, geminiJsonRequest(request), signal),
    tier,
  )
}

function toolContents(messages: ToolTurnRequest['messages']) {
  const calls = new Map<string, { name: string; id?: string }>()
  return messages.map(message => {
    if (message.role === 'user') return { role: 'user', parts: [{ text: message.text }] }
    if (message.role === 'assistant') {
      for (const call of message.toolCalls) calls.set(call.id, { name: call.name })
      for (const item of message.providerItems ?? []) {
        if (!item || typeof item !== 'object' || !('functionCall' in item)) continue
        const raw = item.functionCall
        if (!raw || typeof raw !== 'object' || !('id' in raw) || typeof raw.id !== 'string')
          continue
        const call = calls.get(raw.id)
        if (call) calls.set(raw.id, { name: call.name, id: raw.id })
      }
      // Preserve thought signatures on the exact parts and in the order Gemini returned.
      return {
        role: 'model',
        parts: message.providerItems ?? [
          ...(message.text ? [{ text: message.text }] : []),
          ...message.toolCalls.map(call => ({
            functionCall: { name: call.name, args: call.input },
          })),
        ],
      }
    }
    const parts = message.results.map(result => {
      const call = calls.get(result.callId)
      if (!call)
        throw new ModelProviderError('invalid-request', 'Unmatched Gemini function result.', {
          retryClass: 'permanent',
        })
      const response = result.isError ? { error: result.content } : { output: result.content }
      return { functionResponse: { ...call, response } }
    })
    return { role: 'user', parts }
  })
}

export async function callGeminiToolTurn(
  client: GeminiClient,
  model: string,
  request: ToolTurnRequest,
  tier: 'standard' | 'gemini-api',
  signal?: AbortSignal,
): Promise<ToolTurnResult> {
  const response = await client(
    model,
    {
      systemInstruction: { parts: [{ text: request.instructions }] },
      contents: toolContents(request.messages),
      generationConfig: generationConfig(request),
      tools: [
        {
          functionDeclarations: request.tools.map(tool => ({
            name: tool.name,
            description: tool.description,
            parametersJsonSchema: tool.inputSchema,
          })),
        },
      ],
      toolConfig: { functionCallingConfig: { mode: 'ANY' } },
    },
    signal,
  )
  const { billed, text, toolCalls, parts } = parseAnswer(model, response, tier)
  return { ...billed, output: { text, toolCalls, providerItems: parts } }
}
