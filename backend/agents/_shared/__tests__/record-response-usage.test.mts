import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { countAiUsageRecordsForAgent } from '@voucha/test-helpers'
import { ai_agents } from '@queues/ai-agents/queues'
import { backgroundResponseRecoveryJobId } from '@queues/ai-agents/enqueues/recover-background-response'
import { getBackgroundResponseHooks } from '@modules/openai-utils/create-response'
import { makeDirectOpenAIResult } from '@voucha/test-helpers/agents/model-call-result'
import { sentryCaptureExceptionMock } from '@voucha/test-helpers/vitest.setup.sentry-mock'
import { withReservedAiUsageDay } from '@voucha/test-helpers/with-reserved-ai-usage-day'
import { runWithBackgroundResponseJob } from '../background-response-job-context.mts'
import { createBackgroundResponseSession } from '../record-response-background-hooks.mts'
import { callRecordingModelUsage } from '../call-recording-model-usage.mts'

const usage = { input_tokens: 101, output_tokens: 52 }
const tokens = { inputTokens: 101, outputTokens: 52 }

async function callWithCreatedResponse(agentSlug: string, responseId: string): Promise<void> {
  await callRecordingModelUsage(
    async () => {
      await getBackgroundResponseHooks()?.onResponseCreated(responseId)
      return makeDirectOpenAIResult(responseId, usage)
    },
    {
      agentSlug,
      selection: { provider: 'openai', model: 'gpt-6-luna' },
    },
    { assertDailySpendCapNotBreached: async () => null },
  )
}

function jobContext(overrides: { register?: () => Promise<void>; settle?: () => Promise<void> }) {
  return {
    register: vi.fn<() => Promise<void>>(overrides.register ?? (async () => undefined)),
    settle: vi.fn<() => Promise<void>>(overrides.settle ?? (async () => undefined)),
  }
}

describe('background response ownership and usage', () => {
  it('records inline usage and removes the delayed recovery job after billing', () =>
    withReservedAiUsageDay(1_000_000, async () => {
      const responseId = `resp_${randomUUID()}`
      const agentSlug = `inline-${randomUUID()}`
      try {
        await callWithCreatedResponse(agentSlug, responseId)
        await expect(countAiUsageRecordsForAgent(agentSlug, tokens)).resolves.toBe(1)
        const recovery = await ai_agents.getJob(backgroundResponseRecoveryJobId(responseId))
        expect(recovery ?? null).toBeNull()
      } finally {
        const recovery = await ai_agents.getJob(backgroundResponseRecoveryJobId(responseId))
        if (recovery) await recovery.remove()
      }
    }))

  it('saves a job-owned response id, then clears it once usage is recorded', () =>
    withReservedAiUsageDay(1_000_000, async () => {
      const responseId = `resp_${randomUUID()}`
      const agentSlug = `job-${randomUUID()}`
      const job = jobContext({})
      await runWithBackgroundResponseJob(job, () => callWithCreatedResponse(agentSlug, responseId))
      expect(job.register).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ responseId, agentSlug }),
      )
      expect(job.settle).toHaveBeenCalledExactlyOnceWith(responseId)
      await expect(countAiUsageRecordsForAgent(agentSlug, tokens)).resolves.toBe(1)
    }))

  it('keeps a successful paid result when clearing its saved job id fails', () =>
    withReservedAiUsageDay(1_000_000, async () => {
      const responseId = `resp_${randomUUID()}`
      const agentSlug = `job-settle-failed-${randomUUID()}`
      const job = jobContext({
        settle: async () => {
          throw new Error('job data update failed')
        },
      })
      sentryCaptureExceptionMock.mockClear()
      await runWithBackgroundResponseJob(job, () => callWithCreatedResponse(agentSlug, responseId))
      await expect(countAiUsageRecordsForAgent(agentSlug, tokens)).resolves.toBe(1)
      expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
    }))

  it('records an unregistered response when saving its id fails', () =>
    withReservedAiUsageDay(1_000_000, async () => {
      const responseId = `resp_${randomUUID()}`
      const agentSlug = `job-register-failed-${randomUUID()}`
      const job = jobContext({
        register: async () => {
          throw new Error('job data update failed')
        },
      })
      sentryCaptureExceptionMock.mockClear()
      await runWithBackgroundResponseJob(job, () => callWithCreatedResponse(agentSlug, responseId))
      await expect(countAiUsageRecordsForAgent(agentSlug, tokens)).resolves.toBe(1)
      expect(job.settle).not.toHaveBeenCalled()
      expect(sentryCaptureExceptionMock).toHaveBeenCalledOnce()
    }))

  it('keeps delayed recovery queued on aborted session calls until explicitly settled', async () => {
    const responseId = `resp_${randomUUID()}`
    const promptVersionId = randomUUID()
    const session = createBackgroundResponseSession({
      agentSlug: 'eval-judge',
      promptVersionId,
      resolvedModel: '6',
      communityId: null,
      postId: null,
      createdAt: new Date(),
    })
    try {
      await expect(
        session.run(async () => {
          await getBackgroundResponseHooks()?.onResponseCreated(responseId)
          throw new DOMException('aborted', 'TimeoutError')
        }),
      ).rejects.toThrow('aborted')
      const recovery = await ai_agents.getJob(backgroundResponseRecoveryJobId(responseId))
      expect(recovery?.data).toMatchObject({
        backgroundResponses: [
          expect.objectContaining({
            responseId,
            agentSlug: 'eval-judge',
            promptVersionId,
            resolvedModel: '6',
          }),
        ],
      })
      await session.settle()
      const settled = await ai_agents.getJob(backgroundResponseRecoveryJobId(responseId))
      expect(settled ?? null).toBeNull()
    } finally {
      const recovery = await ai_agents.getJob(backgroundResponseRecoveryJobId(responseId))
      if (recovery) await recovery.remove()
    }
  })
})
