import { randomUUID } from 'node:crypto'
import { Response } from 'undici'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { findAiUsageRecordForPost, listAiUsageRecordsForClassifierRun } from '@voucha/test-helpers'
import { withReservedAiUsageDay } from '@voucha/test-helpers/with-reserved-ai-usage-day'
import {
  releaseCurrentClassifierUsage,
  withCurrentClassifierUsage,
  withSeededClassifierUsage,
} from '@voucha/test-helpers/classifier-current-usage'
import { getSpendCapFields, SpendCapBreachError } from '@services/ai-usage'
import { claimClassifierRun } from '@services/classifier-runs'
import type { StructuredDecisionFetch } from '@modules/structured-decisions'
import {
  expireClassifierRunLeaseForTest,
  getClassifierRunFacts,
} from '@voucha/test-helpers/data-stores/psql/classifier-runs/run-facts'
import { POST_CLASSIFIER_SYSTEM_USERNAME } from '@voucha/types/entities/post-classifier'
import {
  createPostClassifierExecutionFixture,
  initializePostClassifierExecutionTests,
} from '@voucha/test-helpers/data-stores/psql/post-classifier/execution'
import { createPostClassifierClient } from './classifier-client.mts'
import { executePostClassifierRun } from './classifier-execute.mts'
import {
  decisionResponseBody,
  readAskedQuestions,
} from '@voucha/test-helpers/structured-decision-dialect'
import { OPENAI_DECISION_SELECTION } from '@voucha/test-helpers/agents/classifiers/fixtures'

type Dependencies = Parameters<typeof executePostClassifierRun>[1]

function makeBilledResponse(init: Parameters<StructuredDecisionFetch>[1], responseId: string) {
  return decisionResponseBody(init, {
    id: responseId,
    usage: { input_tokens: 12, output_tokens: 3 },
    answers: Object.keys(readAskedQuestions(init)).map(id => ({ id, type: 'noul', noul: 0.9 })),
  })
}

function createBillingDependencies(
  input: Awaited<ReturnType<typeof createPostClassifierExecutionFixture>>,
  fetch: StructuredDecisionFetch,
): Dependencies {
  return {
    createClient: hooks =>
      createPostClassifierClient(
        {
          postId: input.post.id,
          communityId: input.community.id,
          selection: OPENAI_DECISION_SELECTION,
          classifierRunId: hooks.classifierRunId,
          beforeAttempt: hooks.beforeAttempt,
        },
        { apiKey: 'test-key', fetch },
      ),
  }
}

describe('post classifier billing', () => {
  let release: (() => Promise<void>) | undefined

  beforeAll(async () => {
    release = await initializePostClassifierExecutionTests()
  })

  afterEach(releaseCurrentClassifierUsage)
  afterAll(async () => release?.())

  it('releases a spend-denied admission without dispatching or consuming an attempt', async () => {
    await withReservedAiUsageDay(0, async () => {
      const input = await createPostClassifierExecutionFixture()
      const fetch = vi.fn<StructuredDecisionFetch>()

      await expect(
        executePostClassifierRun(input, createBillingDependencies(input, fetch)),
      ).rejects.toBeInstanceOf(SpendCapBreachError)
      expect(fetch).not.toHaveBeenCalled()
      expect(
        (await getClassifierRunFacts(input.post.id, POST_CLASSIFIER_SYSTEM_USERNAME))[0],
      ).toMatchObject({
        provider_attempts_started: 0,
        lease_token: null,
      })

      const reclaimed = await claimClassifierRun(input.adapter, {
        runId: input.run.runId,
        subject: input.run.subject,
        inputSha256: input.run.inputSha256,
        configurationSha256: input.run.configurationSha256,
        leaseSeconds: 60,
      })
      expect(reclaimed.kind).toBe('claimed')
    })
  })

  it('records attributed billed usage once when the run replays', async () => {
    await withCurrentClassifierUsage(async trackRunId => {
      const input = await createPostClassifierExecutionFixture()
      trackRunId(input.run.runId)
      const responseId = `decision-${randomUUID()}`
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
        return Response.json(makeBilledResponse(init, responseId))
      })
      const dependencies = createBillingDependencies(input, fetch)

      expect(await executePostClassifierRun(input, dependencies)).toBe('persisted')
      expect(await executePostClassifierRun(input, dependencies)).toBe('replay')
      expect(fetch).toHaveBeenCalledOnce()
      await expect(
        findAiUsageRecordForPost(input.post.id, 'post-classifier'),
      ).resolves.toMatchObject({
        input_tokens: 12,
        output_tokens: 0,
        community_id: input.community.id,
        pricing_status: 'priced',
      })
      await expect(listAiUsageRecordsForClassifierRun(input.run.runId)).resolves.toHaveLength(1)
    })
  })

  it('never bills again when a reclaimed lease finds the outcomes already durable', async () => {
    await withCurrentClassifierUsage(async trackRunId => {
      const input = await createPostClassifierExecutionFixture()
      trackRunId(input.run.runId)
      const responseId = `decision-${randomUUID()}`
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
        return Response.json(makeBilledResponse(init, responseId))
      })
      const dependencies = createBillingDependencies(input, fetch)
      expect(await executePostClassifierRun(input, dependencies)).toBe('persisted')

      await expireClassifierRunLeaseForTest(input.run.runId)
      const reclaimed = await claimClassifierRun(input.adapter, {
        runId: input.run.runId,
        subject: input.run.subject,
        inputSha256: input.run.inputSha256,
        configurationSha256: input.run.configurationSha256,
        leaseSeconds: 60,
      })
      if (reclaimed.kind !== 'outcomes_ready') throw new Error(`Unexpected: ${reclaimed.kind}`)

      expect(
        await executePostClassifierRun({ ...input, lease: reclaimed.lease }, dependencies),
      ).toBe('replay')
      expect(fetch).toHaveBeenCalledOnce()
      expect(
        (await getClassifierRunFacts(input.post.id, POST_CLASSIFIER_SYSTEM_USERNAME))[0],
      ).toMatchObject({
        provider_attempts_started: 1,
      })
      await expect(listAiUsageRecordsForClassifierRun(input.run.runId)).resolves.toHaveLength(1)
    })
  })

  describe('a signal that aborts after the provider returned', () => {
    /** `coverage: false` returns the executor a decoded decision that answers no question. */
    async function runAbortingAfterProvider(coverage: boolean, maxAttempts: number) {
      const input = await createPostClassifierExecutionFixture()
      const responseId = `decision-${randomUUID()}`
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) => {
        return Response.json(makeBilledResponse(init, responseId))
      })
      const controller = new AbortController()
      const dependencies = createBillingDependencies(input, fetch)
      const createClient = dependencies.createClient
      dependencies.createClient = hooks => {
        const client = createClient(hooks)
        return {
          decide: async (request, signal) => {
            const response = await client.decide(request, signal)
            controller.abort(new Error('worker shutting down'))
            return coverage ? response : { ...response, answers: [] }
          },
        }
      }
      const run = executePostClassifierRun(
        { ...input, maxAttempts, signal: controller.signal },
        dependencies,
      )
      return { input, responseId, fetch, run }
    }

    it('persists the billed decision with one attempt and one billing call', async () => {
      await withCurrentClassifierUsage(async trackRunId => {
        const { input, fetch, run } = await runAbortingAfterProvider(true, 3)
        trackRunId(input.run.runId)

        expect(await run).toBe('persisted')
        expect(fetch).toHaveBeenCalledOnce()
        await expect(listAiUsageRecordsForClassifierRun(input.run.runId)).resolves.toHaveLength(1)
        expect(
          (await getClassifierRunFacts(input.post.id, POST_CLASSIFIER_SYSTEM_USERNAME))[0],
        ).toMatchObject({
          provider_attempts_started: 1,
          outcomes_persisted_at: expect.any(Date),
          terminal_failed_at: null,
        })
      })
    })

    it('records a post-return failure as invalid-result, never as a provider error', async () => {
      await withReservedAiUsageDay(1_000_000, async () => {
        const { input, fetch, run } = await runAbortingAfterProvider(false, 1)

        expect(await run).toBe('terminal')
        expect(fetch).toHaveBeenCalledOnce()
        await expect(listAiUsageRecordsForClassifierRun(input.run.runId)).resolves.toHaveLength(1)
        expect(
          (await getClassifierRunFacts(input.post.id, POST_CLASSIFIER_SYSTEM_USERNAME))[0],
        ).toMatchObject({
          provider_attempts_started: 1,
          outcomes_persisted_at: null,
          terminal_failure_kind: 'invalid-result',
        })
      })
    })
  })

  it('records a billed response that fails strict decision decoding', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const input = await createPostClassifierExecutionFixture()
      const responseId = `decision-${randomUUID()}`
      const fetch = vi.fn<StructuredDecisionFetch>(async (_url, init) =>
        Response.json(
          decisionResponseBody(init, {
            id: responseId,
            usage: { input_tokens: 12, output_tokens: 3 },
            answers: [],
          }),
        ),
      )

      await expect(
        executePostClassifierRun(input, createBillingDependencies(input, fetch)),
      ).rejects.toMatchObject({ code: 'invalid-response' })
      await expect(
        findAiUsageRecordForPost(input.post.id, 'post-classifier'),
      ).resolves.toMatchObject({ pricing_status: 'priced', community_id: input.community.id })
      await expect(listAiUsageRecordsForClassifierRun(input.run.runId)).resolves.toHaveLength(1)
    })
  })

  it('reports an ambiguous provider failure', async () => {
    await withReservedAiUsageDay(1_000_000, async () => {
      const input = await createPostClassifierExecutionFixture()
      await expect(
        executePostClassifierRun(
          input,
          createBillingDependencies(input, async () => new Response('', { status: 503 })),
        ),
      ).rejects.toMatchObject({ code: 'provider-error' })
    })
  })
})

describe('classifier usage fixture', () => {
  afterEach(releaseCurrentClassifierUsage)

  it('preserves the next classifier clock and spend cap when an interrupted seed resumes', async () => {
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const interrupted = withSeededClassifierUsage(
      () => {
        started.resolve()
        return resume.promise
      },
      async () => {
        throw new Error('An interrupted seed must not reach the run callback')
      },
    )
    await started.promise
    releaseCurrentClassifierUsage()

    await withCurrentClassifierUsage(async () => {
      const now = Date.UTC(2030, 0, 1)
      vi.setSystemTime(now)
      const cap = getSpendCapFields()
      expect(cap.enabled).toBe(false)

      resume.resolve()
      await expect(interrupted).rejects.toMatchObject({ name: 'AbortError' })
      expect(Date.now()).toBe(now)
      expect(getSpendCapFields()).toEqual(cap)
    })
  })
})
