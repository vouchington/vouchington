import {
  ModelProviderError,
  unusable,
  type BilledModelResponse,
  type ToolCall,
} from '@vouchington/ai/providers'

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function parseAnswer(
  model: string,
  response: unknown,
  tier: 'standard' | 'batch' | 'gemini-api',
) {
  const usage = isObject(response) && response.usageMetadata
  if (
    !isObject(response) ||
    !isObject(usage) ||
    typeof response.responseId !== 'string' ||
    !response.responseId
  )
    throw new ModelProviderError(
      'invalid-response',
      'Gemini returned incomplete billing metadata.',
      { retryClass: 'permanent', ambiguousBilled: true },
    )
  const {
    promptTokenCount,
    cachedContentTokenCount = 0,
    candidatesTokenCount = 0,
    thoughtsTokenCount = 0,
    toolUsePromptTokenCount = 0,
  } = usage
  if (
    !count(promptTokenCount) ||
    !count(cachedContentTokenCount) ||
    cachedContentTokenCount > promptTokenCount ||
    !count(candidatesTokenCount) ||
    !count(thoughtsTokenCount) ||
    !count(toolUsePromptTokenCount)
  )
    throw new ModelProviderError('invalid-response', 'Gemini returned invalid token usage.', {
      retryClass: 'permanent',
      ambiguousBilled: true,
    })

  const billed: BilledModelResponse = {
    provider: 'gemini',
    transport: 'direct',
    serviceTier: tier,
    model:
      typeof response.modelVersion === 'string' && response.modelVersion
        ? response.modelVersion
        : model,
    responseId: response.responseId,
    usage: {
      inputTokens: promptTokenCount + toolUsePromptTokenCount,
      cacheReadTokens: cachedContentTokenCount,
      cacheWrite5mTokens: 0,
      cacheWrite1hTokens: 0,
      outputTokens: candidatesTokenCount + thoughtsTokenCount,
      reasoningOutputTokens: thoughtsTokenCount,
    },
  }
  if (isObject(response.promptFeedback) && response.promptFeedback.blockReason)
    throw unusable('refusal', 'Gemini blocked the prompt.', billed)
  const candidate: unknown = Array.isArray(response.candidates) && response.candidates[0]
  if (!isObject(candidate) || typeof candidate.finishReason !== 'string')
    throw unusable('invalid-response', 'Gemini returned no completed candidate.', billed)
  if (candidate.finishReason === 'MAX_TOKENS')
    throw unusable('output-truncated', 'Gemini reached the output limit.', billed)
  if (
    ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII'].includes(
      candidate.finishReason,
    )
  )
    throw unusable('refusal', 'Gemini blocked the response.', billed)
  if (
    candidate.finishReason !== 'STOP' ||
    !isObject(candidate.content) ||
    !Array.isArray(candidate.content.parts)
  )
    throw unusable('invalid-response', 'Gemini returned an incomplete candidate.', billed)

  // Blocked responses can omit zero-valued counts. A completed answer always has output.
  if (!candidatesTokenCount)
    throw new ModelProviderError('invalid-response', 'Gemini omitted candidate usage.', {
      retryClass: 'permanent',
      ambiguousBilled: true,
    })
  const parts: unknown[] = candidate.content.parts
  const toolCalls: ToolCall[] = []
  let text = ''
  for (const [index, part] of parts.entries()) {
    if (!isObject(part)) throw unusable('invalid-response', 'Invalid Gemini part.', billed)
    if (part.thought === true) continue
    if (typeof part.text === 'string') text += part.text
    if (part.functionCall !== undefined) {
      const call = part.functionCall
      if (!isObject(call) || typeof call.name !== 'string' || !call.name || !isObject(call.args))
        throw unusable('invalid-response', 'Invalid Gemini function call.', billed)
      // Vertex can omit call ids. Use a transcript-local id without adding it to the signed parts.
      toolCalls.push({
        id: typeof call.id === 'string' && call.id ? call.id : `${billed.responseId}-${index}`,
        name: call.name,
        input: call.args,
      })
    }
  }
  if (!text && !toolCalls.length)
    throw unusable('invalid-response', 'Gemini returned no answer.', billed)
  return { billed, text, toolCalls, parts }
}
