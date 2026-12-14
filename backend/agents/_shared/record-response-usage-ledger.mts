import { recordAiUsage } from '@services/ai-usage'
import onError from '@modules/on-error'
import { ai_agents } from '@queues/ai-agents/queues'
import { backgroundResponseRecoveryJobId } from '@queues/ai-agents/enqueues/recover-background-response'
import type { ModelUsage } from '@vouchington/ai/providers'
import { getBackgroundResponseJobContext } from './background-response-job-context.mts'

export interface BackgroundResponseRegistration {
  responseId: string
  createdAt: Date
}

/** Which classifier run's provider attempt made a call, and how long the response took. */
export interface ClassifierUsageAttribution {
  runId: string
  latencyMs: number
}

interface ClaimRegisteredResponseUsageParams {
  /** `anthropic`, `openai`, `gemini` or `typesafe`; the `ai_model_providers` finite set guards the column. */
  provider: string
  transport: string
  usage: ModelUsage
  model: string
  serviceTier: string
  agentSlug: string
  promptVersionId?: string
  resolvedModel?: string
  communityId?: string | null
  postId?: string | null
  registration?: BackgroundResponseRegistration
  /** Set only by classifier clients, which never register a background response. */
  classifier?: ClassifierUsageAttribution
  createdAt?: Date
}

/**
 * Writes the ai_usage_records row, then clears the response id from its owning job or removes an
 * inline call's delayed recovery job. A failure to settle recovery is reported rather than thrown:
 * failing a successful model call would replay the paid processor.
 */
export async function claimRegisteredResponseUsage({
  registration,
  createdAt,
  classifier,
  ...usage
}: ClaimRegisteredResponseUsageParams): Promise<void> {
  const replayId = registration?.responseId.trim()
  await recordAiUsage({
    ...(replayId && replayId.length <= 100 ? { replayResponseId: replayId } : {}),
    createdAt: registration?.createdAt ?? createdAt,
    classifierRunId: classifier?.runId,
    latencyMs: classifier?.latencyMs,
    ...usage,
  })
  if (!registration) return
  await settleRegisteredBackgroundResponse(registration)
}

/** Removes the job-owned or delayed inline recovery entry once usage is billed. */
export async function settleRegisteredBackgroundResponse(
  registration: BackgroundResponseRegistration,
): Promise<void> {
  try {
    const job = getBackgroundResponseJobContext()
    if (job) {
      await job.settle(registration.responseId)
    } else {
      await (
        await ai_agents.getJob(backgroundResponseRecoveryJobId(registration.responseId))
      )?.remove()
    }
  } catch (err) {
    onError(
      err instanceof Error
        ? err
        : new Error('Failed to settle billed response recovery', { cause: err }),
    )
  }
}
