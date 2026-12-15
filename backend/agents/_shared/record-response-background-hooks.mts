import { enqueueRecoverBackgroundResponse } from '@queues/ai-agents/enqueues/recover-background-response'
import onError from '@modules/on-error'
import { getBackgroundResponseJobContext } from './background-response-job-context.mts'
import {
  runWithBackgroundResponseHooks,
  type BackgroundResponseHooks,
} from '@modules/openai-utils/create-response'
import {
  settleRegisteredBackgroundResponse,
  type BackgroundResponseRegistration,
} from './record-response-usage-ledger.mts'

interface BackgroundResponseRegistrationParams {
  agentSlug: string
  promptVersionId?: string
  resolvedModel?: string
  communityId?: string | null
  postId?: string | null
  createdAt: Date
}

export function createBackgroundResponseRegistrationHooks(
  params: BackgroundResponseRegistrationParams,
): {
  hooks: BackgroundResponseHooks
  getRegistration: () => BackgroundResponseRegistration | undefined
} {
  let registration: BackgroundResponseRegistration | undefined
  return {
    hooks: {
      onResponseCreated: async responseId => {
        const response = {
          responseId,
          agentSlug: params.agentSlug,
          promptVersionId: params.promptVersionId,
          resolvedModel: params.resolvedModel,
          communityId: params.communityId ?? null,
          postId: params.postId ?? null,
          createdAt: params.createdAt.toISOString(),
        }
        try {
          // A job saves its own response id; an inline call admits a delayed job to check it.
          const job = getBackgroundResponseJobContext()
          await (job ? job.register(response) : enqueueRecoverBackgroundResponse(response))
          registration = { responseId, createdAt: params.createdAt }
        } catch (err) {
          // Recovery is a cheap guard against a paid replay. Losing it must not fail the call.
          onError(
            err instanceof Error
              ? err
              : new Error('Background response registration failed', { cause: err }),
          )
        }
      },
    },
    getRegistration: () => registration,
  }
}

/** Wraps an inline OpenAI call in recovery registration and clears the job once billed. */
export function createBackgroundResponseSession(params: BackgroundResponseRegistrationParams) {
  const { hooks, getRegistration } = createBackgroundResponseRegistrationHooks(params)
  return {
    run: <T,>(callback: () => Promise<T>) => runWithBackgroundResponseHooks(hooks, callback),
    settle: async () => {
      const registration = getRegistration()
      if (registration) await settleRegisteredBackgroundResponse(registration)
    },
  }
}
