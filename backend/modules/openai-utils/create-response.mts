import type {
  ResponseCreateParamsStreaming,
  ResponseInput,
  ResponseStreamEvent,
} from 'openai/resources/responses/responses'
import {
  type CompletedOpenAIResponse,
  createOpenAICompatibleResponseWithRetries,
  isOpenAIResponseNotCompletedError,
  streamOpenAIResponseEvents,
} from '@vouchington/ai/openai'
import onError from '@modules/on-error'
import { getBackgroundResponseHooks } from './background-response-context.mts'
import { cancelOpenAIResponse } from './background-response-teardown.mts'
import openai from './client.mts'
import { withOpenAIFlexFallback } from './flex-fallback.mts'
import { getOpenAIResponseAttemptHooks } from './response-attempt-context.mts'

export * from './background-response-context.mts'
export * from './background-response-teardown.mts'
export * from './response-attempt-context.mts'

type RawCreateParams = Parameters<typeof openai.responses.create>[0]
type RawCreateOptions = Parameters<typeof openai.responses.create>[1]

export type OpenAIResponseInput = string | ResponseInput
// `background` is deliberately not part of the caller-visible params (#8836): createOpenAIResponse
// always creates in the background (durability against worker crashes/redeploys), so it is baked
// into this file rather than being a per-caller choice that could silently drift.
export type CreateResponseParams = Omit<RawCreateParams, 'input' | 'background'> & {
  input: OpenAIResponseInput
}

/* no-mistakes: integration=openai */
export async function createOpenAIResponse(
  params: CreateResponseParams,
  options?: RawCreateOptions,
): Promise<CompletedOpenAIResponse> {
  return withOpenAIFlexFallback(params, 'openai', async (attemptParams, priorAttempts) => {
    const streamParams: ResponseCreateParamsStreaming = {
      ...attemptParams,
      stream: true,
      background: true,
    }
    const { stream } = await createOpenAICompatibleResponseWithRetries(
      async (request, requestOptions) => openai.responses.create(request, requestOptions),
      streamParams,
      options,
      { priorAttempts, beforeAttempt: getOpenAIResponseAttemptHooks()?.beforeAttempt },
    )
    return drainBackgroundOpenAIResponse(stream, options?.signal)
  })
}

/**
 * createOpenAIResponse's internal background stream consumer. Discards every delta —
 * createOpenAIResponse is the "give me the finished response" API, not a streaming one — and
 * reports the response id to whatever BackgroundResponseHooks are in scope (the agent-layer
 * usage-recording wrapper) as soon as it's known, via the AsyncLocalStorage context in
 * background-response-context.mts. On any failure after the id is known, cancels the response
 * before rethrowing so an aborted or crashed drain does not keep billing unattended.
 */
async function drainBackgroundOpenAIResponse(
  stream: AsyncIterable<ResponseStreamEvent>,
  signal: AbortSignal | null | undefined,
): Promise<CompletedOpenAIResponse> {
  const hooks = getBackgroundResponseHooks()
  let responseId: string | undefined
  const events = streamOpenAIResponseEvents(stream, {
    signal,
    onResponseId: async id => {
      responseId = id
      await hooks?.onResponseCreated(id)
    },
  })
  try {
    return await drainAsyncGenerator(events)
  } catch (err) {
    // A response that reached a terminal failed/incomplete/cancelled status (e.g. max_output_tokens)
    // is already done billing — cancelling it is a wasted request on a routine path, exactly the RPM
    // cost this whole feature exists to avoid. Only an interrupted drain (abort, network failure,
    // process crash) -- or a response still queued/in_progress despite the error, matching the
    // sweeper's status check in reconcile.mts -- leaves a response worth cancelling.
    if (
      responseId &&
      (!isOpenAIResponseNotCompletedError(err) ||
        err.status === 'queued' ||
        err.status === 'in_progress')
    ) {
      await cancelOpenAIResponse(responseId).catch(onError)
    }
    throw err
  }
}

async function drainAsyncGenerator<Yielded, Returned>(
  generator: AsyncGenerator<Yielded, Returned>,
): Promise<Returned> {
  let result = await generator.next()
  while (!result.done) {
    // oxlint-disable-next-line no-await-in-loop -- each .next() advances the SSE stream's cursor; it cannot resolve until the previous yield has
    result = await generator.next()
  }
  return result.value
}
