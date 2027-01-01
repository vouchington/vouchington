import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { requireBackgroundCpuJob } from '@queues/background-cpu/enqueues/registry'
import {
  createTestTopic,
  createTestUserDirect,
  deleteTestPost,
  getLanguageDetectionStateForTest,
  insertTestPost,
  insertTestRssFeed,
  insertTestRssFeedItem,
} from '@voucha/test-helpers'
import { addUrl } from '@services/urls'
import { waitForQueueDomainTestResult } from '@voucha/test-helpers/queue-domain-controls'
import { useRealGlideRoutingWorker } from '@voucha/test-helpers/real-glide-routing-worker'
import { BACKGROUND_CPU_QUEUE_NAME, type BackgroundCpuDomain } from '@queues/background-cpu/config'
import { createBackgroundCpuWorker } from '../workers/create-worker.mts'
import { BACKGROUND_CPU_HANDLERS } from './handlers.mts'

vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

describe('background-cpu production routing through real GlideMQ', () => {
  const { trackMutation, startWorker } = useRealGlideRoutingWorker<
    BackgroundCpuDomain,
    ReturnType<typeof createBackgroundCpuWorker>
  >({
    queueName: BACKGROUND_CPU_QUEUE_NAME,
    defaultDomains: ['content-analysis'],
    createWorker: options =>
      createBackgroundCpuWorker({ ...options, handlers: BACKGROUND_CPU_HANDLERS }),
  })

  describe('content analysis', () => {
    it('runs a registered language detection handler and persists its result', async ({
      signal,
    }) => {
      const user = await trackMutation(signal, () => createTestUserDirect())
      const suffix = randomUUID()
      const postId = await trackMutation(signal, () =>
        insertTestPost({
          title: `Language detection ${suffix}`,
          slug: `cpu-language-${suffix}`,
          markdown: 'This is an English language article with enough words for detection.',
          createdById: user.id,
        }),
      )
      const { queue, worker } = await startWorker(signal)
      const settled = Promise.withResolvers<'completed' | 'failed'>()
      const outcome = waitForQueueDomainTestResult(settled.promise, signal)
      worker.on('completed', () => settled.resolve('completed'))
      worker.on('failed', () => settled.resolve('failed'))

      const definition = requireBackgroundCpuJob('content-analysis.post')
      try {
        const job = await trackMutation(signal, () =>
          queue.add(definition.name, { id: postId }, definition.options),
        )
        expect(job).toBeTruthy()
        await expect(outcome).resolves.toBe('completed')
        await expect(getLanguageDetectionStateForTest('posts', postId)).resolves.toMatchObject({
          lingua_rs_input_sha256: expect.any(Buffer),
          lingua_rs_detected_at: expect.any(Date),
        })
      } finally {
        await deleteTestPost(postId)
      }
    })

    it('detects the language of every RSS item in one batch job', async ({ signal }) => {
      const suffix = randomUUID()
      const itemIds = await trackMutation(signal, async () => {
        const topic = await createTestTopic()
        const rssFeedId = await insertTestRssFeed({ topicId: topic.id, title: `CPU ${suffix}` })
        return Promise.all(
          ['a', 'b'].map(async name => {
            const url = await addUrl(null, `https://cpu-rss-${name}-${suffix}.example.com/item`)
            return insertTestRssFeedItem({
              rssFeedId,
              urlId: url!.id,
              guid: `cpu-rss-${name}-${suffix}`,
              itemData: { title: 'This is an English language article with enough words' },
              contentSha256: Buffer.alloc(32, 0),
            })
          }),
        )
      })
      const { queue, events } = await startWorker(signal)
      const completed = waitForQueueDomainTestResult(once(events, 'completed', { signal }), signal)
      const definition = requireBackgroundCpuJob('content-analysis.rss_feed_items')
      const job = await trackMutation(signal, () =>
        queue.add(definition.name, { ids: itemIds }, definition.options),
      )
      if (!job) throw new Error('Expected RSS language detection job')

      const [event] = await completed
      expect(event).toMatchObject({ jobId: job.id })
      const states = await Promise.all(
        itemIds.map(id => getLanguageDetectionStateForTest('rss_feed_items', id)),
      )
      expect(states.map(state => state.lingua_rs_detected_language)).toEqual(['en', 'en'])
    })

    it('acknowledges replay of a purged private upload', async ({ signal }) => {
      const { queue, events } = await startWorker(signal)
      const completed = waitForQueueDomainTestResult(once(events, 'completed', { signal }), signal)
      const definition = requireBackgroundCpuJob('content-analysis.private-media')
      const job = await trackMutation(signal, () =>
        queue.add(definition.name, { id: randomUUID() }, definition.options),
      )
      if (!job) throw new Error('Expected private media job')
      const [event] = await completed
      expect(event).toMatchObject({ jobId: job.id })
    })

    it('rejects a staydown hash job without its image id', async ({ signal }) => {
      const { queue, events } = await startWorker(signal)
      const failed = waitForQueueDomainTestResult(once(events, 'failed', { signal }), signal)
      const definition = requireBackgroundCpuJob('content-analysis.staydown-hash')
      const job = await trackMutation(signal, () =>
        queue.add(definition.name, {}, { ...definition.options, attempts: 1 }),
      )
      if (!job) throw new Error('Expected staydown hash job')

      const [event] = await failed
      expect(event).toMatchObject({ jobId: job.id })
      const stored = await queue.getJob(job.id)
      expect(await stored?.getState()).toBe('failed')
    })
  })

  it('fails an unknown job without retrying it', async ({ signal }) => {
    const { queue, events } = await startWorker(signal)
    const failed = waitForQueueDomainTestResult(once(events, 'failed', { signal }), signal)
    const job = await trackMutation(signal, () =>
      queue.add('content-analysis.unknown', {}, { attempts: 3, priority: 10 }),
    )
    if (!job) throw new Error('Expected unknown CPU job')

    const [event] = await failed
    expect(event).toMatchObject({ jobId: job.id })
    const stored = await queue.getJob(job.id)
    expect(await stored?.getState()).toBe('failed')
    expect(stored?.attemptsMade).toBeLessThan(3)
  })

  it('rejects a malformed Gemini reconciliation before reading entities', async ({ signal }) => {
    const { queue, events } = await startWorker(signal, ['gemini-embeddings'])
    const failed = waitForQueueDomainTestResult(once(events, 'failed', { signal }), signal)
    const definition = requireBackgroundCpuJob('gemini-embeddings.reconcile_existing')
    const job = await trackMutation(signal, () =>
      queue.add(definition.name, { entityType: 'unknown' }, definition.options),
    )
    if (!job) throw new Error('Expected reconciliation job')

    const [event] = await failed
    expect(event).toMatchObject({ jobId: job.id })
    const stored = await queue.getJob(job.id)
    expect(await stored?.getState()).toBe('failed')
  })

  it('parks a registered job outside its selected domain without spending an attempt', async ({
    signal,
  }) => {
    const { queue, events } = await startWorker(signal)
    const delayed = waitForQueueDomainTestResult(once(events, 'delay-changed', { signal }), signal)
    const definition = requireBackgroundCpuJob('gemini-embeddings.post')
    const job = await trackMutation(signal, () =>
      queue.add(definition.name, { id: randomUUID() }, definition.options),
    )
    if (!job) throw new Error('Expected Gemini CPU job')

    const [event] = await delayed
    expect(event).toMatchObject({ jobId: job.id })
    const stored = await queue.getJob(job.id)
    expect(await stored?.getState()).toBe('delayed')
    expect(stored?.attemptsMade).toBe(0)
  })
})
