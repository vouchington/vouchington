import { gradeClassifierOutput } from './classifier-grader.mts'
import { buildClassifierEvalRequest } from './classifier-requests.mts'
import { gradeStoryChoice, prepareStoryChoiceRequest } from './story-choice.mts'
import { buildStoryPostGraderDetail } from './story-post.mts'
import { evaluateStoryPostDeterministic } from './story-post-deterministic.mts'
import { prepareStoryPostRequest } from './story-post-requests.mts'
import { gradeTopics, prepareTopicRequest } from './topics.mts'
import type { ClassifierEvalPrimitive, Prompt } from '@services/evals/admission-classifiers'
import type { planRequests } from './rounds.mts'
import type { EvalSnapshot } from './render.mts'
import type { JsonBatchResult } from '@modules/model-providers'
import { MODEL_PRICES } from '@modules/model-providers/pricing-table'
import { recordAiUsage } from '@services/ai-usage/record'
import type { Attempt, EffectiveBounds, Run } from '@services/evals/run-types'
import { type GenerateJsonRequest, isModelProviderError } from '@vouchington/ai/providers'
import { isStructuredDecisionError } from '@vouchington/ai/structured-decisions'
import { getUsageCostMicrounits } from '@vouchington/ai/usage'

export function classifierEvalContext(
  arm: Pick<Run['arms'][number], 'effective_bounds'>,
  prompt: Pick<Prompt, 'primitive' | 'lower_threshold' | 'upper_threshold'>,
): { primitive: ClassifierEvalPrimitive; bounds: EffectiveBounds } {
  return {
    primitive:
      prompt.primitive === 'choice' || prompt.primitive === 'score' ? prompt.primitive : 'noul',
    bounds: arm.effective_bounds ?? {
      default: { lower: prompt.lower_threshold, upper: prompt.upper_threshold },
      candidates: {},
    },
  }
}

/** Render the same sanitized external content as a live classifier, without loading a subject. */
export async function prepareEvalRequest(
  prompt: string,
  snapshot: EvalSnapshot,
  safetyIdentifier?: string,
  communityPrompt = false,
  primitive: ClassifierEvalPrimitive = 'noul',
): Promise<GenerateJsonRequest<unknown>> {
  if (snapshot.grader_kind === 'topics')
    return prepareTopicRequest(prompt, snapshot, safetyIdentifier)
  if (snapshot.grader_kind === 'story_choice')
    return prepareStoryChoiceRequest(prompt, snapshot, safetyIdentifier)
  if (snapshot.grader_kind === 'story_post')
    return prepareStoryPostRequest(prompt, snapshot, safetyIdentifier)
  return buildClassifierEvalRequest(prompt, snapshot, safetyIdentifier, communityPrompt, primitive)
}

export function evalPilotFailure(error: unknown, signal?: AbortSignal): JsonBatchResult<unknown> {
  if (isModelProviderError(error) && error.billedResponse)
    return { error: 'invalid_output', billed: error.billedResponse }
  if (signal?.aborted) return { error: 'timeout' }
  if (isModelProviderError(error)) {
    if (error.status === 408) return { error: 'timeout' }
    if (['invalid-response', 'refusal', 'output-truncated'].includes(error.code))
      return { error: 'invalid_output' }
  }
  if (error instanceof Error && error.name === 'TimeoutError') return { error: 'timeout' }
  return { error: 'provider' }
}

export type AttemptInput = {
  snapshot: EvalSnapshot
  promptVersionId: string
  attemptNumber: number
  communityId: string | null
  byo: boolean
  detail?: Record<string, unknown>
  result: JsonBatchResult<unknown>
  primitive?: ClassifierEvalPrimitive
  bounds?: EffectiveBounds
}

export function safeGradeEvalAttempt(input: AttemptInput): Attempt {
  try {
    return gradeEvalAttempt(input)
  } catch (err) {
    if (
      !('result' in input.result) ||
      !(err instanceof TypeError || err instanceof RangeError || isStructuredDecisionError(err))
    ) {
      throw err
    }
    // A response that cannot be graded is still billable. Keep no malformed output.
    return gradeEvalAttempt({
      ...input,
      result: { error: 'invalid_output', billed: input.result.result },
    })
  }
}

export async function finishEvalAttempt(input: AttemptInput): Promise<Attempt> {
  const { result } = input
  const billed = 'result' in result ? result.result : result.billed
  if (billed) {
    await recordAiUsage({
      ...billed,
      replayResponseId: billed.responseId,
      agentSlug: input.byo ? 'eval-byo' : 'eval',
      communityId: input.communityId,
    })
  }
  return safeGradeEvalAttempt(input)
}

export function gradeEvalAttempt(input: AttemptInput): Attempt {
  const { snapshot, result } = input
  const billed = 'result' in result ? result.result : result.billed
  const cost = billed ? getUsageCostMicrounits(billed, MODEL_PRICES) : 0
  const attempt = {
    prompt_version_id: input.promptVersionId,
    eval_case_id: snapshot.id,
    attempt_number: input.attemptNumber,
    cost_microunits: cost ?? 0,
    raw_output: null,
    candidate_scores: {},
  }
  if ('error' in result) {
    const detail: Record<string, unknown> = { ...input.detail }
    if (cost === null) detail.unpriced = true
    if (result.diagnostic) detail.diagnostic = result.diagnostic
    return {
      ...attempt,
      passed: null,
      error_kind: result.error,
      grader_detail: Object.keys(detail).length ? detail : null,
    }
  }
  const raw_output = result.result.output
  if (snapshot.grader_kind === 'topics') {
    const { passed, detail } = gradeTopics(snapshot, raw_output)
    return {
      ...attempt,
      raw_output,
      passed,
      error_kind: null,
      grader_detail: { ...detail, unpriced: cost === null },
    }
  }
  if (snapshot.grader_kind === 'story_post') {
    const { passed, output, checks, metrics } = evaluateStoryPostDeterministic(snapshot, raw_output)
    return {
      ...attempt,
      raw_output: output,
      passed,
      error_kind: null,
      grader_detail: buildStoryPostGraderDetail({ checks, metrics }, null, cost === null),
    }
  }
  if (!input.bounds) throw new TypeError('Missing classifier bounds')
  if (snapshot.grader_kind === 'story_choice') {
    const { candidate_scores, passed, detail } = gradeStoryChoice(
      snapshot,
      raw_output,
      input.bounds.default.lower,
    )
    return {
      ...attempt,
      raw_output,
      candidate_scores,
      passed,
      error_kind: null,
      grader_detail: { ...detail, unpriced: cost === null },
    }
  }
  const { passed, candidate_scores, detail } = gradeClassifierOutput(
    input.primitive ?? 'noul',
    snapshot,
    raw_output,
    input.bounds,
  )
  return {
    ...attempt,
    raw_output,
    candidate_scores,
    grader_detail: { ...detail, unpriced: cost === null },
    passed,
    error_kind: null,
  }
}

export async function prepareBatchItems(
  prompt: Prompt,
  actor: string,
  cases: EvalSnapshot[],
  planned: ReturnType<typeof planRequests>,
) {
  const primitive: ClassifierEvalPrimitive =
    prompt.primitive === 'choice' || prompt.primitive === 'score' ? prompt.primitive : 'noul'
  const requests = new Map<string, Awaited<ReturnType<typeof prepareEvalRequest>>>()
  const active = new Set(planned.map(item => item.snapshot.id))
  for (const snapshot of cases) {
    if (!active.has(snapshot.id)) continue
    try {
      // oxlint-disable-next-line no-await-in-loop -- render each case once, bounding candidate fan-out
      const request = await prepareEvalRequest(
        prompt.prompt,
        snapshot,
        actor,
        prompt.community_prompt,
        primitive,
      )
      requests.set(snapshot.id, request)
    } catch (err) {
      if (!(err instanceof TypeError || err instanceof RangeError)) throw err
    }
  }
  const items = planned.flatMap(({ id, snapshot }) => {
    const request = requests.get(snapshot.id)
    return request ? [{ id, request }] : []
  })
  return { requests, items }
}
