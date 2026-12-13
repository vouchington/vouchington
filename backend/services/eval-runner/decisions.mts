import { randomUUID } from 'node:crypto'
import { structuredDecisionUsageRecord } from '@agents/_shared/structured-decision-billing-hooks'
import { renderFixedClassifierRequest } from '@agents/classifiers/safe-content'
import { renderEvalClassifier, type EvalSnapshot } from './render.mts'
import type { JsonBatchResult } from '@modules/model-providers'
import {
  createStructuredDecisionClient,
  structuredDecisionApiKey,
  type StructuredDecisionAttemptHooks,
  type StructuredDecisionBilledResponse,
  type StructuredDecisionFetch,
} from '@modules/structured-decisions'
import { type BilledModelResponse, openAIUsageToModelUsage } from '@vouchington/ai/providers'
import {
  isStructuredDecisionError,
  type StructuredDecisionRequest,
} from '@vouchington/ai/structured-decisions'

/** Reconstruct production predicates without loading a live subject, candidate or active prompt. */
export async function prepareEvalDecision(
  prompt: string,
  snapshot: EvalSnapshot,
  communityPrompt = false,
): Promise<StructuredDecisionRequest> {
  const candidates = snapshot.candidate_snapshot
  if (!candidates.length) throw new TypeError('Missing Decisions predicates')
  const { policy, external, questions } = await renderEvalClassifier(
    prompt,
    snapshot,
    communityPrompt,
  )
  const rendered =
    policy === null
      ? { state: external, questions }
      : renderFixedClassifierRequest(policy, questions, external)
  return {
    state: rendered.state,
    questions: rendered.questions.map((question, index) => ({
      id: candidates[index]!.key,
      type: 'noul',
      question,
    })),
  }
}

function decisionBill(value: StructuredDecisionBilledResponse): BilledModelResponse {
  const { response, provider, transport } = structuredDecisionUsageRecord(value)
  // Decisions may omit an id. This synchronous call is never re-polled, so each such
  // physical request gets a distinct usage key even if the response fails strict decoding.
  const id = response.id?.trim()
  return {
    provider,
    transport,
    responseId: id && id.length <= 100 ? id : randomUUID(),
    model: response.model ?? 'unknown-model',
    serviceTier: response.service_tier ?? 'unknown-tier',
    usage: openAIUsageToModelUsage(response.usage),
  }
}

type Options = {
  apiKey?: string
  fetch?: StructuredDecisionFetch
  beforeAttempt?: StructuredDecisionAttemptHooks['beforeAttempt']
}

/* no-mistakes: integration=openai */
export async function runEvalDecision(
  model: string,
  request: StructuredDecisionRequest,
  options: Options = {},
): Promise<JsonBatchResult<unknown>> {
  let billed: BilledModelResponse | undefined
  const client = createStructuredDecisionClient({
    transport: 'openai',
    model,
    apiKey: structuredDecisionApiKey('openai', options.apiKey),
    fetch: options.fetch,
    hooks: {
      beforeAttempt: options.beforeAttempt,
      onBilledResponse: async value => {
        billed = decisionBill(value)
      },
    },
  })
  const signal = AbortSignal.timeout(30_000)
  try {
    const response = await client.decide(request, signal)
    if (!billed) throw new Error('Decisions did not report usage')
    const scores = response.answers.map(answer => {
      if (answer.type !== 'noul') throw new TypeError('Expected a classifier predicate')
      return { key: answer.id, probability: answer.probability }
    })
    return { result: { ...billed, output: { scores } } }
  } catch (err) {
    if (!billed && signal.aborted) return { error: 'timeout' }
    if (!billed && (!isStructuredDecisionError(err) || err.code !== 'invalid-response')) throw err
    return { error: 'invalid_output', billed }
  }
}
