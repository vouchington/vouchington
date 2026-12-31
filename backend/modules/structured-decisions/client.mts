import { ModelProviderError } from '@vouchington/ai/providers'
import type { Response } from 'undici'
import {
  StructuredDecisionError,
  type StructuredDecisionRequest,
  type StructuredDecisionResult,
  classifyByStatus,
  classifyOpenAIFailure,
  classifyProviderResponse,
  decodeOpenAIResult,
  decodeResult,
  describeProviderErrorDetail,
  parseBilledUsage,
  readProviderErrorDetail,
  validateRequest,
} from '@vouchington/ai/structured-decisions'
import { createTransportRequest, fetchStructuredDecisionProvider } from './transport.mts'
import type {
  CreateStructuredDecisionClientOptions,
  StructuredDecisionAttemptHooks,
  StructuredDecisionClient,
  StructuredDecisionFetch,
} from './types.mts'

const OPENAI_MODEL = /^gpt-6-luna(?:-[A-Za-z0-9.-]+)?$/

function classifierFor(transport: CreateStructuredDecisionClientOptions['transport']) {
  return transport === 'openai' ? classifyOpenAIFailure : classifyByStatus
}

export function createStructuredDecisionClient(
  options: CreateStructuredDecisionClientOptions,
): StructuredDecisionClient {
  if (options.apiKey.trim().length === 0)
    throw new StructuredDecisionError(
      'invalid-request',
      'A structured-decision API key is required.',
      undefined,
      {
        cause: new ModelProviderError('client-unavailable', 'Missing Decisions credential.', {
          retryClass: 'permanent',
        }),
      },
    )
  const fetch = options.fetch ?? fetchStructuredDecisionProvider
  return {
    decide: async (request, signal) => {
      validateRequest(request)
      throwIfAborted(signal)
      const dispatch = createTransportRequest(
        options.transport,
        options.apiKey,
        request,
        options.model,
      )
      const requestStartedAt = new Date()
      // The client makes exactly one attempt, so this is the only chance to recheck a billing
      // precondition (e.g. the daily spend cap) close to the physical request.
      await options.hooks?.beforeAttempt?.({ requestStartedAt })
      throwIfAborted(signal)
      return attemptDecision({
        dispatch,
        fetch,
        hooks: options.hooks,
        request,
        requestStartedAt,
        signal,
        transport: options.transport,
      })
    },
  }
}

type AttemptOptions = {
  dispatch: ReturnType<typeof createTransportRequest>
  fetch: StructuredDecisionFetch
  hooks: StructuredDecisionAttemptHooks | undefined
  request: StructuredDecisionRequest
  requestStartedAt: Date
  signal?: AbortSignal
  transport: CreateStructuredDecisionClientOptions['transport']
}

async function attemptDecision(options: AttemptOptions): Promise<StructuredDecisionResult> {
  let response: Response
  try {
    response = await options.fetch(options.dispatch.url, {
      method: 'POST',
      redirect: 'error',
      headers: options.dispatch.headers,
      body: JSON.stringify(options.dispatch.body),
      signal: options.signal,
    })
  } catch (err) {
    throwIfAborted(options.signal)
    throw new StructuredDecisionError(
      'provider-error',
      'Structured-decision transport failed.',
      undefined,
      {
        cause: err,
        failure: { retryClass: classifierFor(options.transport)(undefined, undefined) },
      },
    )
  }
  if (!response.ok) return rejectResponse(response, options)
  return decodeBilledResponse(response, options)
}

async function rejectResponse(response: Response, options: AttemptOptions): Promise<never> {
  // Never throws: an unreadable or non-JSON body leaves the status as the only signal.
  const detail = await readProviderErrorDetail(response)
  const failure = classifyProviderResponse(classifierFor(options.transport), response, detail)
  const summary = detail && describeProviderErrorDetail(detail)
  const error = new StructuredDecisionError(
    'provider-error',
    `Structured-decision provider returned HTTP ${response.status}${summary ? ` (${summary})` : ''}.`,
    response.status,
    { failure },
  )
  throw error
}

async function decodeBilledResponse(
  response: Response,
  options: AttemptOptions,
): Promise<StructuredDecisionResult> {
  let raw: unknown
  try {
    raw = await response.json()
  } catch (err) {
    throw new StructuredDecisionError(
      'invalid-response',
      'Provider returned malformed JSON.',
      undefined,
      { cause: err },
    )
  }
  if (options.transport === 'gemini' && record(raw)) {
    const usage = record(raw.usage) ? raw.usage : {}
    raw = {
      ...raw,
      model: options.dispatch.body.model,
      usage: { input_tokens: usage.total_input_tokens, output_tokens: 0 },
      answers: record(raw.prompt_feedback) && raw.prompt_feedback.block_reason ? null : raw.answers,
    }
  }
  // Usage is only validated/reported when a caller actually wants billing recorded: a caller
  // that passes no `onBilledResponse` hook keeps the old lenient behavior (decode proceeds even
  // if `usage` is absent or malformed), since nothing downstream depends on it in that case.
  if (options.hooks?.onBilledResponse) {
    const usage = parseBilledUsage(raw)
    if (!usage) {
      throw new StructuredDecisionError(
        'invalid-response',
        'Provider response did not contain readable usage.',
      )
    }
    await options.hooks.onBilledResponse({
      id: record(raw) ? raw.id : undefined,
      model:
        options.transport === 'openrouter'
          ? options.dispatch.body.model
          : record(raw)
            ? raw.model
            : undefined,
      usage,
      transport: options.transport,
      requestStartedAt: options.requestStartedAt,
    })
  }
  if (options.transport === 'openai')
    return decodeOpenAIResult(raw, options.request, {
      fallbackProvider: options.dispatch.provider,
      isExpectedModel: model => OPENAI_MODEL.test(model),
    })
  if (options.dispatch.restoreAnswers && record(raw))
    raw = { ...raw, answers: options.dispatch.restoreAnswers(raw.answers) }
  return decodeResult(raw, options.request, {
    fallbackProvider: options.dispatch.provider,
    isExpectedModel: model => model === options.dispatch.body.model,
    isExpectedProvider: () => true,
  })
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason
}
