import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { requireBackgroundCpuJob } from '@queues/background-cpu/enqueues/registry'
import { acquireEmbeddingCreationCooldown } from '@voucha/test-helpers/embedding-creation-cooldown'
import { waitForQueueDomainTestResult } from '@voucha/test-helpers/queue-domain-controls'
import { useRealGlideRoutingWorker } from '@voucha/test-helpers/real-glide-routing-worker'
import { BACKGROUND_CPU_QUEUE_NAME, type BackgroundCpuDomain } from '@queues/background-cpu/config'
import { createBackgroundCpuWorker } from '../workers/create-worker.mts'
import { BACKGROUND_CPU_HANDLERS } from '../processors/handlers.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

const MALFORMED_IMAGE_CREATION_CASE = {
  name: 'gemini-embeddings.create_images',
  domain: 'gemini-embeddings',
  data: { cursor: 'invalid' },
  message: 'Invalid embedding scan cursor',
} as const

type MalformedDispatchCase = {
  name: Parameters<typeof requireBackgroundCpuJob>[0]
  domain: BackgroundCpuDomain
  data: Record<string, unknown>
  message: string
}

describe('background-cpu production routing through real GlideMQ', () => {
  const { trackMutation, startWorker, close } = useRealGlideRoutingWorker<
    BackgroundCpuDomain,
    ReturnType<typeof createBackgroundCpuWorker>
  >({
    queueName: BACKGROUND_CPU_QUEUE_NAME,
    defaultDomains: ['content-analysis'],
    createWorker: options =>
      createBackgroundCpuWorker({ ...options, handlers: BACKGROUND_CPU_HANDLERS }),
  })
  let currentSignal: AbortSignal
  beforeEach(context => {
    currentSignal = context.signal
  })

  async function dispatchMalformedJob(signal: AbortSignal, testCase: MalformedDispatchCase) {
    const { queue, events, worker } = await startWorker(signal, [testCase.domain])
    const failed = waitForQueueDomainTestResult(once(events, 'failed', { signal }), signal)
    const workerFailed = waitForQueueDomainTestResult(once(worker, 'failed', { signal }), signal)
    const activeJobIds: string[] = []
    worker.on('active', activeJob => activeJobIds.push(activeJob.id))
    const definition = requireBackgroundCpuJob(testCase.name)
    const job = await trackMutation(signal, () =>
      queue.add(definition.name, testCase.data, { ...definition.options, attempts: 1 }),
    )
    if (!job) throw new Error('Expected malformed CPU job')

    const [[event], [failedJob, error]] = await Promise.all([failed, workerFailed])
    const stored = await queue.getJob(job.id)
    const storedFailure = stored
      ? {
          state: await stored.getState(),
          failedReason: stored.failedReason,
          attemptsMade: stored.attemptsMade,
        }
      : null
    return { job, definition, event, failedJob, error, activeJobIds, storedFailure }
  }

  it.each([
    {
      name: 'crawl.crawl_url',
      domain: 'crawl',
      data: {},
      message: 'Crawl URL job .url_id is required',
    },
    {
      name: 'crawl.boilerplate_removal',
      domain: 'crawl',
      data: {},
      message: 'Boilerplate removal job requires .hostname_id and .parent_path',
    },
    {
      name: 'crawl.crawl_referral_link',
      domain: 'crawl',
      data: {},
      message: 'Crawl referral link job .linkId is required',
    },
    {
      name: 'crawl.unfurl_referral_link',
      domain: 'crawl',
      data: {},
      message: 'Unfurl referral link job .parentLinkId is required',
    },
    {
      name: 'gemini-embeddings.post',
      domain: 'gemini-embeddings',
      data: {},
      message: 'Post job requires id in job.data',
    },
    {
      name: 'ai-spend-cap.recheck',
      domain: 'ai-spend-cap',
      data: { day: 'invalid', generation: randomUUID() },
      message: 'Invalid UTC day: invalid',
    },
  ] as const)('rejects malformed $name payloads in their domain runner', async testCase => {
    const { job, definition, event, failedJob, error, activeJobIds, storedFailure } =
      await dispatchMalformedJob(currentSignal, testCase)
    expect(event).toMatchObject({ jobId: job.id, failedReason: testCase.message })
    expect(failedJob).toMatchObject({ id: job.id, failedReason: testCase.message })
    expect(activeJobIds.filter(id => id === job.id)).toEqual([job.id])
    expect(error).toMatchObject({ message: testCase.message })
    expect(storedFailure).toEqual(
      definition.options.removeOnFail === true
        ? null
        : { state: 'failed', failedReason: testCase.message, attemptsMade: 1 },
    )
  })

  describe('with reserved creation cooldown', () => {
    // no-mistakes-timeout-reason: advisory lock serializes shared embedding creation cooldown fixture across forks
    beforeEach(async ({ signal }) => {
      const cooldown = await acquireEmbeddingCreationCooldown(signal)
      cooldown.beforeRelease(close)
    }, 25_000)

    it('rejects malformed gemini-embeddings.create_images payloads in their domain runner', async ({
      signal,
    }) => {
      const testCase = MALFORMED_IMAGE_CREATION_CASE
      const { job, definition, event, failedJob, error, activeJobIds, storedFailure } =
        await dispatchMalformedJob(signal, testCase)
      expect(event).toMatchObject({ jobId: job.id, failedReason: testCase.message })
      expect(failedJob).toMatchObject({ id: job.id, failedReason: testCase.message })
      expect(activeJobIds.filter(id => id === job.id)).toEqual([job.id])
      expect(error).toMatchObject({ message: testCase.message })
      expect(storedFailure).toEqual(
        definition.options.removeOnFail === true
          ? null
          : { state: 'failed', failedReason: testCase.message, attemptsMade: 1 },
      )
    })
  })

  it('acknowledges a staydown job for an image that no longer exists', async ({ signal }) => {
    const { queue, events } = await startWorker(signal)
    const completed = waitForQueueDomainTestResult(once(events, 'completed', { signal }), signal)
    const definition = requireBackgroundCpuJob('content-analysis.staydown-hash')
    const job = await trackMutation(signal, () =>
      queue.add(definition.name, { id: randomUUID() }, definition.options),
    )
    if (!job) throw new Error('Expected missing-image CPU job')

    const [event] = await completed
    expect(event).toMatchObject({ jobId: job.id })
    const stored = await queue.getJob(job.id)
    expect(await stored?.getState()).toBe('completed')
    expect(stored?.returnvalue).toEqual({ success: true })
  })

  it('completes an exhausted language backfill without changing its retained cursor', async ({
    signal,
  }) => {
    const { queue, events } = await startWorker(signal)
    const completed = waitForQueueDomainTestResult(once(events, 'completed', { signal }), signal)
    const definition = requireBackgroundCpuJob('content-analysis.backfill_users')
    const cursor = { sweepStartedAt: '1970-01-01T00:00:00.000Z' }
    const job = await trackMutation(signal, () =>
      queue.add(definition.name, { cursor }, definition.options),
    )
    if (!job) throw new Error('Expected retained language backfill CPU job')

    const [event] = await completed
    expect(event).toMatchObject({ jobId: job.id })
    const stored = await queue.getJob(job.id)
    expect(await stored?.getState()).toBe('completed')
    expect(stored?.data).toEqual({ cursor })
    expect(stored?.returnvalue).toEqual({ updated: 0, hasMore: false })
  })
})
