import { geminiQuestions } from './gemini.mts'
import {
  type DecisionTransportRequest,
  type StructuredDecisionRequest,
  buildDecisionTransportRequest,
  buildOpenAIDecisionRequest,
} from '@vouchington/ai/structured-decisions'
import { getLongRunningExternalRequestDispatcher } from '@modules/utils/http'
import { fetch as undiciFetch, type Response } from 'undici/index.js'
import { GEMINI_DECISION_MODEL, openRouterDecision } from './openrouter.mts'
import type { StructuredDecisionTransport } from './types.mts'
const OPENAI_DECISIONS_URL = 'https://api.openai.com/v1/decisions'
const OPENAI_DECISION_MODEL = 'gpt-6-luna'
export function createTransportRequest(
  transport: StructuredDecisionTransport,
  apiKey: string,
  request: StructuredDecisionRequest,
  model?: string,
): DecisionTransportRequest & { restoreAnswers?: (answers: unknown) => unknown } {
  if (transport === 'openrouter') {
    if (!model || !openRouterDecision(model))
      throw new RangeError('Unsupported OpenRouter decision model')
    return buildDecisionTransportRequest(
      { url: 'https://openrouter.ai/api/v1/decisions', provider: 'OpenRouter', model, apiKey },
      request,
    )
  }
  if (transport === 'gemini') {
    const { questions, restoreAnswers } = geminiQuestions(request)
    return {
      restoreAnswers,
      url: 'https://generativelanguage.googleapis.com/v1beta/decisions',
      provider: 'Google',
      headers: { 'x-goog-api-key': apiKey, 'content-type': 'application/json' },
      body: {
        model: model ?? GEMINI_DECISION_MODEL,
        input: request.state,
        questions,
      },
    }
  }
  // OpenAI documents no `service_tier` (flex) for Decisions, so none is sent.
  return buildOpenAIDecisionRequest(
    { url: OPENAI_DECISIONS_URL, apiKey, model: model ?? OPENAI_DECISION_MODEL },
    request,
  )
}
/* no-mistakes: integration=google */
/* no-mistakes: integration=openai */
/* no-mistakes: integration=openrouter */
export async function fetchStructuredDecisionProvider(
  url: string,
  init: Parameters<typeof undiciFetch>[1],
): Promise<Response> {
  return undiciFetch(url, {
    ...init,
    dispatcher: getLongRunningExternalRequestDispatcher(),
  })
}

export function structuredDecisionApiKey(
  transport: StructuredDecisionTransport,
  override?: string,
): string {
  if (transport === 'openrouter') return override ?? ''
  if (transport === 'gemini') return override ?? process.env.GEMINI_API_KEY ?? ''
  return override ?? process.env.OPENAI_API_KEY ?? ''
}
