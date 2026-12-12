import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { assertDailySpendCapNotBreached, SpendCapBreachError } from '@services/ai-usage'
import {
  type BilledModelResponse,
  type ModelCallResult,
  type ModelProviderError,
  isModelProviderError,
} from '@vouchington/ai/providers'
import type { ModelSelection } from '@modules/model-providers/types'
import { recordModelProviderAlarm } from '@modules/on-error'
import { isOpenAIResponseNotCompletedError } from '@vouchington/ai/openai'
import {
  runWithBackgroundResponseHooks,
  runWithOpenAIResponseAttemptHooks,
} from '@modules/openai-utils/create-response'
import { createOpenAIResponseAttemptHooks } from './openai-response-attempt-hooks.mts'
import { recordModelUsage } from './record-model-usage.mts'
import { createBackgroundResponseRegistrationHooks } from './record-response-background-hooks.mts'
import { recordAgentResponseUsage } from './record-response-usage.mts'

export interface CallRecordingModelUsageParams {
  /** The ledger `agent_slug`; also the service whose spend and alarms this call belongs to. */
  agentSlug: string
  selection: ModelSelection
  promptVersionId?: string
  communityId?: string | null
  postId?: string | null
  /** The classifier run whose agent made this call; its ledger row is attributed to the run. */
  classifierRunId?: string
  /**
   * Runs after the spend-cap check and immediately before the request is dispatched, so a caller
   * can reserve a durable provider attempt that a rejected admission never consumes.
   */
  beforeDispatch?: () => Promise<void>
  /**
   * The caller's deadline.
   */
  signal?: AbortSignal
}

type CallRecordingModelUsageDeps = {
  assertDailySpendCapNotBreached?: typeof assertDailySpendCapNotBreached
  recordModelProviderAlarm?: typeof recordModelProviderAlarm
  recordModelUsage?: typeof recordModelUsage
}

/** Failures an operator must fix: a retry never helps, so each one raises an alarm. */
const ALARMED_CODES: ReadonlySet<string> = new Set([
  'client-unavailable',
  'credit-balance-too-low',
  'authentication',
  'permission',
])

/**
 * Runs one model call and attempts to append its usage row, whichever provider served it: a resolved result,
 * a billed 2xx answer that turned out unusable (a refusal, truncation or schema-invalid output,
 * which carry their billed response), and an OpenAI response that did not complete (which still
 * billed tokens).
 *
 * Checks recorded daily spend before each provider call. This best-effort read can be cached, and
 * concurrent calls can overshoot the cap. A confirmed breach throws SpendCapBreachError, handled
 * like the worker's own check. Direct OpenAI runs inside the background-response scope, so a crash
 * between "completed" and "recorded" leaves the response for the owning job's recovery. A failure
 * that needs an operator (a missing credential, exhausted credits, or a rejected key) raises an alarm.
 */
export async function callRecordingModelUsage<T>(
  run: () => Promise<ModelCallResult<T>>,
  params: CallRecordingModelUsageParams,
  deps: CallRecordingModelUsageDeps = {},
): Promise<ModelCallResult<T>> {
  const { agentSlug, selection, communityId, postId, classifierRunId } = params
  const promptAttribution = params.promptVersionId
    ? { promptVersionId: params.promptVersionId, resolvedModel: selection.model }
    : {}
  if (selection.provider === 'gemini') {
    try {
      await assertGeminiEnabled()
    } catch (err) {
      if (isModelProviderError(err)) alarmProviderFailure(err, params, deps)
      throw err
    }
  }
  const checkSpendCap = deps.assertDailySpendCapNotBreached ?? assertDailySpendCapNotBreached
  const breach = await checkSpendCap(agentSlug)
  if (breach) throw new SpendCapBreachError(breach)
  await params.beforeDispatch?.()
  const requestStartedAt = new Date()
  const background =
    selection.provider === 'openai'
      ? createBackgroundResponseRegistrationHooks({
          agentSlug,
          ...promptAttribution,
          communityId,
          postId,
          createdAt: requestStartedAt,
        })
      : undefined
  const attemptHooks = createOpenAIResponseAttemptHooks(agentSlug, deps)
  const record = (billed: BilledModelResponse) =>
    (deps.recordModelUsage ?? recordModelUsage)({
      agentSlug,
      communityId,
      postId,
      ...promptAttribution,
      provider: billed.provider,
      transport: billed.transport,
      model: billed.model,
      serviceTier: billed.serviceTier,
      usage: billed.usage,
      registration: background?.getRegistration(),
      createdAt: requestStartedAt,
      ...(classifierRunId
        ? {
            classifier: {
              runId: classifierRunId,
              latencyMs: Math.max(0, Date.now() - requestStartedAt.getTime()),
            },
          }
        : {}),
    })

  let result: ModelCallResult<T>
  try {
    result = await runWithOpenAIResponseAttemptHooks(attemptHooks, () =>
      background ? runWithBackgroundResponseHooks(background.hooks, run) : run(),
    )
  } catch (err) {
    if (isOpenAIResponseNotCompletedError(err)) {
      await recordAgentResponseUsage({
        response: err,
        ...promptAttribution,
        agentSlug,
        communityId,
        postId,
        transport: 'direct',
        registration: background?.getRegistration(),
        createdAt: requestStartedAt,
      })
    } else if (isModelProviderError(err)) {
      if (err.billedResponse) await record(err.billedResponse)
      alarmProviderFailure(err, params, deps)
    }
    throw err
  }
  await record(result)
  return result
}

function alarmProviderFailure(
  err: ModelProviderError,
  { agentSlug, selection }: CallRecordingModelUsageParams,
  deps: CallRecordingModelUsageDeps,
): void {
  if (ALARMED_CODES.has(err.code)) {
    ;(deps.recordModelProviderAlarm ?? recordModelProviderAlarm)({
      kind:
        err.code === 'credit-balance-too-low' || err.code === 'client-unavailable'
          ? err.code
          : 'provider-rejected',
      service: agentSlug,
      provider: selection.provider,
      status: err.status,
    })
  }
}
