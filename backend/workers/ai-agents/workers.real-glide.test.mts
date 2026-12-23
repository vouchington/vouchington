import '@voucha/test-helpers/vitest.setup.sentry-mock'
import { randomUUID } from 'node:crypto'
import { Queue } from 'glide-mq'
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { RateLimitError } from 'openai'
import { StructuredDecisionError } from '@vouchington/ai/structured-decisions'
import * as glideMq from '@data-stores/valkey-glide-mq'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import {
  AI_AGENTS_QUEUE_NAME,
  CLASSIFIER_RUN_BACKOFF,
  aiAgentsQueueConfig,
} from '@queues/ai-agents/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { disableSpendCapForTest } from '@voucha/test-helpers/ai-agents-spend-cap'
import { startAIAgentWorkerForTest } from '@voucha/test-helpers/ai-agent-worker-lifecycle'
import {
  createAIAgentReportFixture,
  installAIAgentProviderFixtures,
} from '@voucha/test-helpers/ai-agent-worker-fixtures'
import { classifierRunBackoffMs } from './processors/classifier-run-backoff.mts'
import { createAIAgentsWorker } from './workers/core.mts'

vi.hoisted(() => {
  const url = new URL(process.env.VALKEY_URL || 'redis://localhost:6379')
  url.pathname = String(crypto.getRandomValues(new Uint32Array(1))[0] || 1)
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
})

/** A Gemini classifier's run job for a run that does not exist, so it settles without a model call. */
function missingClassifierRun() {
  return {
    name: 'classifier-run',
    data: {
      classifier: 'post-classifier',
      runId: randomUUID(),
      postId: randomUUID(),
      rssFeedItemId: null,
      inputSha256: '0'.repeat(64),
      configurationSha256: '0'.repeat(64),
    },
  }
}

describe('registered AI agent worker factory and provider failures', () => {
  beforeEach(disableSpendCapForTest)

  it('constructs the actual worker with the dedicated client and exact runtime options', async () => {
    installAIAgentProviderFixtures()
    const prior = {
      concurrency: process.env.WORKER_CONCURRENCY_AI_AGENTS,
    }
    await aiAgentsQueueConfig.waitForInitialization()
    onTestFinished(
      overrideDynamicConfigFieldsForTest(aiAgentsQueueConfig, {
        jobs_per_minute: 42,
        tokens_per_minute: 1234,
      }),
    )
    vi.stubEnv('WORKER_CONCURRENCY_AI_AGENTS', '7')
    const createWorker = vi.spyOn(glideMq, 'createWorker')
    try {
      const runtime = await startAIAgentWorkerForTest()
      expect(createWorker).toHaveBeenCalledExactlyOnceWith(
        AI_AGENTS_QUEUE_NAME,
        expect.any(Function),
        {
          dedicatedCommandClient: true,
          concurrency: 7,
          limiter: { max: 42, duration: 60_000 },
          tokenLimiter: { maxTokens: 1234, duration: 60_000, scope: 'queue' },
          lockDuration: 300_000,
          stalledInterval: 30_000,
          backoffStrategies: { [CLASSIFIER_RUN_BACKOFF.type]: classifierRunBackoffMs },
        },
      )
      expect(createWorker.mock.results[0]?.value).toBe(runtime.worker)
      const options = createWorker.mock.calls[0]?.[2]
      onTestFinished(
        overrideDynamicConfigFieldsForTest(aiAgentsQueueConfig, {
          jobs_per_minute: 43,
          tokens_per_minute: 1235,
        }),
      )
      expect(options?.limiter?.max).toBe(43)
      expect(options?.tokenLimiter?.maxTokens).toBe(1235)
      await runtime.close()
    } finally {
      createWorker.mockRestore()
      vi.stubEnv('WORKER_CONCURRENCY_AI_AGENTS', prior.concurrency)
    }
  })

  it('parks an original OpenAI SDK 429 at its thirty-second deadline', async () => {
    const provider = installAIAgentProviderFixtures()
    const fixture = await createAIAgentReportFixture()
    const rateLimit = new RateLimitError(
      429,
      {},
      'rate limited',
      new Headers({ 'retry-after': '30' }),
    )
    provider.json.set(fixture.author.id, [rateLimit])
    const runtime = await startAIAgentWorkerForTest()
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const outcome = await runtime.run('report-judgement', fixture.data)
      expect(outcome.kind).toBe('delayed')
      expect(outcome.moveToDelayed).toHaveBeenCalledExactlyOnceWith(Date.now() + 30_000)
    } finally {
      vi.useRealTimers()
    }
  })

  it('preserves the original provider outage identity and five-minute backoff', async () => {
    const provider = installAIAgentProviderFixtures()
    const fixture = await createAIAgentReportFixture()
    const outage = new StructuredDecisionError('provider-error', 'HTTP 429', 429, {
      failure: { retryClass: 'transient', retryAfterMs: 5 * 60_000 },
    })
    provider.json.set(fixture.author.id, [outage])
    const runtime = await startAIAgentWorkerForTest()
    const outcome = await runtime.run('report-judgement', fixture.data)
    expect(outcome.kind).toBe('failed')
    expect(outcome.error).toBe(outage)
    expect(classifierRunBackoffMs(1, outcome.error!, () => 0)).toBe(300_000)
  })

  it('starts classifier runs no faster than the configured jobs per minute', async () => {
    vi.stubEnv('WORKER_CONCURRENCY_AI_AGENTS', '2')
    await aiAgentsQueueConfig.waitForInitialization()
    onTestFinished(overrideDynamicConfigFieldsForTest(aiAgentsQueueConfig, { jobs_per_minute: 1 }))
    const queue = new Queue(AI_AGENTS_QUEUE_NAME, {
      connection: workerQueueConnection,
      prefix: workerQueuePrefix,
    })
    onTestFinished(async () => {
      await queue.obliterate({ force: true })
      await queue.close()
    })
    // Both are waiting before the worker starts, so its two slots claim them together.
    await queue.addBulk([missingClassifierRun(), missingClassifierRun()])

    const worker = createAIAgentsWorker()
    const started = Promise.withResolvers<void>()
    const completed = vi.fn<(job: unknown, result: unknown) => void>(() => started.resolve())
    worker.on('completed', completed)
    try {
      await waitForRealGlideEvent(started.promise, 'first classifier run')
    } finally {
      // Closing abandons a limiter wait and drains every job that was admitted.
      await worker.close()
      await glideMq.closeAndUnregisterGlideMQInstance(worker)
    }

    expect(completed).toHaveBeenCalledExactlyOnceWith(expect.anything(), { kind: 'stale' })
  })
})
