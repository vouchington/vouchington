import { randomUUID } from 'node:crypto'
import { structuredDecisionUsageRecord } from '@agents/_shared/structured-decision-billing-hooks'
import {
  isClassifierChoiceKey,
  renderClassifierCandidateQuestion,
  renderFixedClassifierRequest,
  sanitizeClassifierExternalContentParts,
} from '@agents/classifiers/safe-content'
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
import type { EvalSnapshot } from './execution.mts'

/** Reconstruct production predicates without loading a live subject, candidate or active prompt. */
export async function prepareEvalDecision(
  prompt: string,
  snapshot: EvalSnapshot,
  communityPrompt = false,
): Promise<StructuredDecisionRequest> {
  const { candidate_snapshot: candidates, input_snapshot: subject } = snapshot
  const placeholders = prompt.split('{{candidate}}').length - 1
  if (!prompt.trim() || placeholders > 1 || !candidates.length)
    throw new TypeError('Invalid classifier questions')
  if (candidates.length > 400) throw new RangeError('Too many Decisions questions')
  const keys = new Set<string>()
  for (const { key, title, body } of candidates) {
    if (!isClassifierChoiceKey(key) || keys.has(key) || !(title.trim() || body.trim()))
      throw new TypeError('Invalid frozen classifier candidate')
    keys.add(key)
  }
  const extra = (subject.moderation_texts ?? []).map(content => ({ content }))
  const external =
    placeholders || subject.rss_media_type
      ? await sanitizeClassifierExternalContentParts(
          [
            { content: subject.title, isTitle: true },
            { content: subject.body, isRssHtml: Boolean(subject.rss_media_type) },
            ...(communityPrompt ? extra : []),
          ].filter(part => part.content),
          '\n\n',
          subject.rss_media_type
            ? { source: 'rss_feed', contentType: subject.rss_media_type }
            : { source: 'post', contentType: 'user_post' },
        )
      : await sanitizeClassifierExternalContentParts(
          [
            { content: `Title: ${subject.title}`, isTitle: true },
            { content: `Content:\n${subject.body}` },
            ...extra,
          ],
          '\n\n',
          { source: 'post', contentType: 'moderation-content' },
        )
  // A fixed classifier's frozen question is a predicate, not part of the subject.
  // Use the same candidate-name sanitizer for moderator text as for a template substitution.
  const questions = await Promise.all(
    candidates.map(({ title, body }) =>
      placeholders
        ? renderClassifierCandidateQuestion(
            prompt,
            communityPrompt ? body.trim() || title : title.trim() || body,
          )
        : renderClassifierCandidateQuestion('{{candidate}}', body.trim() || title),
    ),
  )
  if (questions.some(question => !question.trim())) throw new TypeError('Empty classifier question')
  const rendered = placeholders
    ? { state: external, questions }
    : renderFixedClassifierRequest(prompt, questions, external)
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
  try {
    const response = await client.decide(request, AbortSignal.timeout(30_000))
    if (!billed) throw new Error('Decisions did not report usage')
    const scores = response.answers.map(answer => {
      if (answer.type !== 'noul') throw new TypeError('Expected a classifier predicate')
      return { key: answer.id, probability: answer.probability }
    })
    return { result: { ...billed, output: { scores } } }
  } catch (err) {
    if (!isStructuredDecisionError(err) || err.code !== 'invalid-response') throw err
    return { error: 'invalid_output', billed }
  }
}
