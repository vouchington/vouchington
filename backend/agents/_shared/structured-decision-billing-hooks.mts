import { assertGeminiEnabled } from '@services/ai-usage/gemini-rollout'
import { assertDailySpendCapNotBreached, SpendCapBreachError } from '@services/ai-usage'
import {
  createStructuredDecisionClient,
  structuredDecisionApiKey,
  type StructuredDecisionModelSelection,
  type StructuredDecisionFetch,
  openRouterDecision,
  type StructuredDecisionAttemptHooks,
  type StructuredDecisionBilledResponse,
} from '@modules/structured-decisions'
import { recordAgentResponseUsage } from './record-response-usage.mts'

export function createLiveDecisionClient(
  selection: StructuredDecisionModelSelection,
  options: { apiKey?: string; fetch?: StructuredDecisionFetch },
  hooks: StructuredDecisionAttemptHooks,
) {
  return createStructuredDecisionClient({
    transport: selection.provider,
    model: selection.model,
    apiKey: structuredDecisionApiKey(selection.provider, options.apiKey),
    fetch: options.fetch,
    hooks: {
      ...hooks,
      beforeAttempt: async attempt => {
        if (selection.provider === 'gemini') await assertGeminiEnabled()
        await hooks.beforeAttempt?.(attempt)
      },
    },
  })
}

type StructuredDecisionBillingSubject = {
  workload: string
  /** The classifier run this client serves; every billed response is attributed to it. */
  classifierRunId: string
  postId?: string | null
  communityId?: string | null
  beforeAttempt?: StructuredDecisionAttemptHooks['beforeAttempt']
}

interface StructuredDecisionBillingHooksDeps {
  assertDailySpendCapNotBreached?: typeof assertDailySpendCapNotBreached
  recordAgentResponseUsage?: typeof recordAgentResponseUsage
}

/**
 * Adds usage accounting and a spend-admission check to one structured-decision workload.
 *
 * The optional `beforeAttempt` is deliberately invoked only after the cap check. Callers use it
 * for durable provider-attempt receipts, so a rejected admission never consumes a retry budget.
 * The structured-decision client has no retry loop; this hook is consequently the last common
 * checkpoint before its one physical provider request.
 */
export function createStructuredDecisionBillingHooks(
  subject: StructuredDecisionBillingSubject,
  deps: StructuredDecisionBillingHooksDeps = {},
): StructuredDecisionAttemptHooks {
  const checkSpendCap = deps.assertDailySpendCapNotBreached ?? assertDailySpendCapNotBreached
  const recordUsage = deps.recordAgentResponseUsage ?? recordAgentResponseUsage
  return {
    beforeAttempt: async attempt => {
      const breach = await checkSpendCap(subject.workload)
      if (breach) throw new SpendCapBreachError(breach)
      await subject.beforeAttempt?.(attempt)
    },
    onBilledResponse: async response => {
      await recordStructuredDecisionUsage(response, subject, recordUsage)
    },
  }
}

async function recordStructuredDecisionUsage(
  response: StructuredDecisionBilledResponse,
  subject: StructuredDecisionBillingSubject,
  recordUsage: typeof recordAgentResponseUsage,
): Promise<void> {
  await recordUsage({
    ...structuredDecisionUsageRecord(response),
    agentSlug: subject.workload,
    postId: subject.postId,
    communityId: subject.communityId,
    classifier: {
      runId: subject.classifierRunId,
      // The body has been read by now: from request start to here is the provider's latency.
      latencyMs: Math.max(0, Date.now() - response.requestStartedAt.getTime()),
    },
    createdAt: response.requestStartedAt,
  })
}

/**
 * The ledger fields of one billed structured decision. OpenAI Decisions reports no service tier and
 * bills input at the model's Standard rates but no output, so its output tokens record as zero.
 * Jev uses a personal OpenRouter key.
 */
export function structuredDecisionUsageRecord(response: StructuredDecisionBilledResponse) {
  const openai = response.transport === 'openai'
  return {
    response: {
      id: typeof response.id === 'string' ? response.id : undefined,
      model: typeof response.model === 'string' ? response.model : undefined,
      usage: openai ? { ...response.usage, output_tokens: 0 } : response.usage,
      service_tier: openai
        ? ('default' as const)
        : response.transport === 'gemini'
          ? ('gemini-api' as const)
          : undefined,
    },
    provider:
      response.transport === 'openrouter' ? routerProvider(response.model) : response.transport,
    transport: response.transport === 'openrouter' ? ('openrouter' as const) : ('direct' as const),
  }
}

function routerProvider(model: unknown) {
  const entry = openRouterDecision(model)
  if (!entry) throw new RangeError('Unsupported OpenRouter decision model')
  return entry.provider
}
