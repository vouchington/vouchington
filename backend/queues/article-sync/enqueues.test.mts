import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readAllQueueJobs } from '@voucha/test-helpers'
import { forgetDedupEntries } from '@voucha/test-helpers/shared-queue-cleanup'
import { enqueueArticleSync } from './enqueues.mts'
import { background } from '@queues/background/queues'

// Real integration test: enqueue against the in-memory glide-mq test queue and assert the
// emitted job's data and deduplication options, instead of mocking the enqueue factory.
describe('enqueueArticleSync', () => {
  // The throttle id is one key for every user, and this fork's in-memory queue outlives the file
  // (isolate:false). A window another file recorded would drop this enqueue (no job to find), and a
  // window left here would drop the admin route test's enqueue.
  const forgetThrottleWindow = () => forgetDedupEntries(background.name, ['article-sync-singleton'])
  beforeEach(forgetThrottleWindow)
  afterEach(forgetThrottleWindow)

  it('enqueues an article-sync.processArticleSync job with the userId, the domain ordering group and the singleton throttle dedup', async () => {
    const userId = `user-${randomUUID()}`

    await enqueueArticleSync(userId)

    const jobs = await readAllQueueJobs(background)
    const job = jobs.find(j => (j.data as { userId?: string }).userId === userId)
    expect(job).toBeDefined()
    expect(job!.data).toEqual({ userId })
    expect(job!.name).toBe('article-sync.processArticleSync')
    expect(job!.opts).toMatchObject({
      priority: 10,
      lockDuration: 120_000,
      ordering: { key: 'article-sync', concurrency: 1 },
      deduplication: { id: 'article-sync-singleton', mode: 'throttle' },
    })
  })
})
