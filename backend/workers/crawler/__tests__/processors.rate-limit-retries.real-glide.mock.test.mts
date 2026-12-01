import { randomUUID } from 'node:crypto'
import { Worker, type Job } from 'glide-mq'
import { describe, expect, it, vi } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { CrawlerRateLimitError } from '@modules/on-error/errors'
import { BACKGROUND_CPU_QUEUE_NAME as CRAWL_URLS_QUEUE_NAME } from '@queues/background-cpu/config'
import { enqueueBulkCrawlUrls } from '@queues/crawler/enqueues'
import { backgroundCpu as crawlUrls } from '@queues/background-cpu/queues'
import { insertTestUrl, insertTestUrlHostname } from '@voucha/test-helpers'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { handleCrawlerProcessorError } from '../processors/outcomes.mts'

vi.hoisted(() => {
  const url = new URL(process.env.VALKEY_URL || 'redis://localhost:6379')
  url.pathname = String(crypto.getRandomValues(new Uint32Array(1))[0])
  vi.stubEnv('VALKEY_WORKER_QUEUE_URL', url.toString())
})
vi.mock<typeof import('glide-mq')>(import('glide-mq'), importOriginal => importOriginal())

const RETRY_AFTER_MS = 60_000

describe('crawler rate-limit handling with real GlideMQ', () => {
  it('completes a rate-limited scheduled crawl without enqueueing a replacement job', async () => {
    const { urlId, url } = await createCrawlerUrlFixture('no-replacement')
    let processedCount = 0
    const completed = Promise.withResolvers<unknown>()
    const worker = new Worker(
      CRAWL_URLS_QUEUE_NAME,
      async (_job: Job) => {
        processedCount += 1
        return handleCrawlerProcessorError(
          urlId,
          new CrawlerRateLimitError(url, 429, 10, RETRY_AFTER_MS),
        )
      },
      {
        connection: workerQueueConnection,
        prefix: workerQueuePrefix,
        concurrency: 1,
        // The crawl job is ranked, so GlideMQ holds it in the scheduled set until the worker's
        // next promotion tick (default 5s) and then reads it from the priority list only after
        // the stream read's block expires. Keep both short on this isolated queue so the wait
        // below measures completion, not the promotion cadence.
        blockTimeout: 100,
        promotionInterval: 100,
      },
    )
    const onCompleted = (job: Job, returnvalue: unknown) => {
      if ((job.data as { url_id?: string } | undefined)?.url_id === urlId) {
        completed.resolve(returnvalue)
      }
    }
    worker.on('completed', onCompleted)
    try {
      await worker.waitUntilReady()

      await enqueueBulkCrawlUrls([{ urlId }])
      const result = await waitForRealGlideEvent(completed.promise, 'rate-limited crawl completion')
      expect(result).toEqual({ rate_limited: true })
      expect(processedCount).toBe(1)
      const jobs = await crawlUrls.searchJobs({ name: 'crawl.crawl_url', data: { url_id: urlId } })
      expect(jobs).toHaveLength(1)
      expect(jobs[0]?.opts.deduplication?.id).toBe(`crawl.crawl_url__${urlId}`)
    } finally {
      worker.off('completed', onCompleted)
      await worker.close(true)
      await crawlUrls.obliterate({ force: true })
      await crawlUrls.close()
    }
  })
})

async function createCrawlerUrlFixture(label: string) {
  const hostname = `crawler-${label}-${randomUUID()}.localhost`
  const hostnameId = await insertTestUrlHostname({ hostname })
  const url = `https://${hostname}/path`
  const urlId = await insertTestUrl({ hostnameId, url })
  return { hostname, hostnameId, url, urlId }
}
