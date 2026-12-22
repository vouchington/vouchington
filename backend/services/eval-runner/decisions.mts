import { randomUUID } from 'node:crypto'
import { structuredDecisionUsageRecord } from '@agents/_shared/structured-decision-billing-hooks'
import { renderFixedClassifierRequest } from '@agents/classifiers/safe-content'
import type { ClassifierEvalPrimitive } from '@services/evals/admission-classifiers'
import { resolveScoreCriteria } from './classifier-schemas.mts'
import { renderEvalClassifier, type EvalSnapshot } from './render.mts'
import { prepareStoryChoiceDecision } from './story-choice.mts'
import { openRouterDecisionCost } from '@modules/model-providers/pricing'
import type { JsonBatchResult } from '@modules/model-providers'
import {
  GEMINI_DECISION_MODEL,
  openRouterDecision,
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
  primitive: ClassifierEvalPrimitive = 'noul',
): Promise<StructuredDecisionRequest> {
  if (snapshot.grader_kind === 'story_choice') {
    return prepareStoryChoiceDecision(prompt, snapshot)
  }
  const candidates = snapshot.candidate_snapshot
  if (!candidates.length) throw new TypeError('Missing Decisions predicates')
  const { policy, external, questions } = await renderEvalClassifier(
    prompt,
    snapshot,
    communityPrompt,
    primitive,
  )
  if (primitive === 'choice') {
    return {
      state: external,
      questions: [
        {
          id: 'choice',
          type: 'choice',
          question: questions[0]!,
          criteria: [...candidates.map(candidate => candidate.key), 'none'],
        },
      ],
    }
  }
  const rendered =
    policy === null
      ? { state: external, questions }
      : renderFixedClassifierRequest(policy, questions, external)
  if (primitive === 'score') {
    return {
      state: rendered.state,
      questions: rendered.questions.map((question, index) => ({
        id: candidates[index]!.key,
        type: 'score',
        question,
        criteria: [...resolveScoreCriteria(candidates[index]!)],
      })),
    }
  }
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
  const usage = openAIUsageToModelUsage(response.usage)
  if (transport === 'openrouter' && usage.reportedCostUsd === undefined && response.model) {
    const cost = openRouterDecisionCost(response.model, usage.inputTokens)
    if (cost !== undefined) usage.reportedCostUsd = cost
  }
  return {
    provider,
    transport,
    responseId: id && id.length <= 100 ? id : randomUUID(),
    model: response.model ?? 'unknown-model',
    serviceTier:
      transport === 'openrouter' ? 'standard' : (response.service_tier ?? 'unknown-tier'),
    usage,
  }
}

type Options = {
  timeoutMs?: number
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
  const transport = openRouterDecision(model)
    ? 'openrouter'
    : model === GEMINI_DECISION_MODEL
      ? 'gemini'
      : model === 'gpt-6-luna'
        ? 'openai'
        : undefined
  if (!transport) throw new RangeError('Unsupported decision model')
  const client = createStructuredDecisionClient({
    transport,
    model,
    apiKey: structuredDecisionApiKey(transport, options.apiKey),
    fetch: options.fetch,
    hooks: {
      beforeAttempt: options.beforeAttempt,
      onBilledResponse: async value => {
        billed = decisionBill(value)
      },
    },
  })
  const signal = AbortSignal.timeout(options.timeoutMs ?? 30_000)
  try {
    const response = await client.decide(request, signal)
    if (!billed) throw new Error('Decisions did not report usage')
    const kind = request.questions[0]?.type
    if (kind === 'choice') {
      const question = request.questions[0]!
      const answer = response.answers[0]
      if (response.answers.length !== 1 || answer?.type !== 'choice' || answer.id !== question.id) {
        throw new TypeError('Expected a choice classifier answer')
      }
      return {
        result: {
          ...billed,
          output: {
            choice: answer.choice,
            scores: question.criteria.map(criterion => {
              const probability = answer.probabilities[criterion]
              if (probability === undefined) {
                throw new TypeError('Choice answer omitted a criterion probability')
              }
              return { key: criterion, probability }
            }),
          },
        },
      }
    }
    if (kind === 'score') {
      const scores = response.answers.map(answer => {
        if (answer.type !== 'score') throw new TypeError('Expected a score classifier answer')
        return { key: answer.id, score: answer.score }
      })
      return { result: { ...billed, output: { scores } } }
    }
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
