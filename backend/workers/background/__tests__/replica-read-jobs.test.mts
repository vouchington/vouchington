import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import {
  replicaReadJobOptions,
  replicaReadJobsConfig,
} from '@data-stores/valkey-glide-mq/replica-read-jobs'
import { ReplicaRowMissingError } from '@modules/queue-errors/replica-row-missing'
import { ai_agents } from '@queues/ai-agents/queues'
import { enqueueBulkAutotaggerRssFeedItems } from '@queues/ai-agents/enqueues/autotagger'
import type { BackgroundDomain } from '@queues/background/config'
import { background } from '@queues/background/queues'
import { enqueueLanguageDetection } from '@queues/content-analysis/enqueues'
import {
  enqueueBulkOnUrlCreatedBestEffort,
  enqueueOnPostDeleted,
  enqueueOnPostUpdated,
} from '@queues/entity-listeners/enqueues'
import { enqueueConversationMessageNotification } from '@queues/notifications/enqueues/messaging'
import { enqueuePostMentions } from '@queues/post-mentions/enqueues'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { createBackgroundProcessor } from '../processors.mts'

const CONFIGURED_DELAY_MS = 7_654

describe('jobs that read the replica', () => {
  beforeAll(() => replicaReadJobsConfig.waitForInitialization())

  it('wait five seconds by default', () => {
    expect(replicaReadJobOptions()).toEqual({
      delay: 5_000,
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000, jitter: 0.5 },
    })
  })

  it.each<[string, (id: string) => Promise<unknown>]>([
    ['a post update without new content', id => Promise.resolve(enqueueOnPostUpdated(id))],
    ['a post deletion', id => Promise.resolve(enqueueOnPostDeleted(id))],
    ['post mentions', id => Promise.resolve(enqueuePostMentions(id))],
    ['language detection', id => enqueueLanguageDetection('post', id)],
    [
      'a conversation notification',
      id => Promise.resolve(enqueueConversationMessageNotification(id, id, id)),
    ],
  ])('%s waits the configured delay', async (_name, enqueue) => {
    configureDelay()
    const job = (await enqueue(randomUUID())) as Job
    onTestFinished(() => job.remove().then(() => undefined))
    expect(job.opts).toMatchObject({
      delay: CONFIGURED_DELAY_MS,
      attempts: 3,
      backoff: { delay: CONFIGURED_DELAY_MS },
    })
  })

  it('a created URL waits the configured delay', async () => {
    configureDelay()
    const id = randomUUID()
    await enqueueBulkOnUrlCreatedBestEffort([id])
    const jobs = (await readAllQueueJobs(background)).filter(
      job => (job.data as { id?: string }).id === id,
    )
    expect(jobs.map(job => job.opts.delay)).toEqual([CONFIGURED_DELAY_MS])
  })

  it('an autotagger pass waits the configured delay', () => {
    configureDelay()
    using addBulk = vi.spyOn(ai_agents, 'addBulk').mockResolvedValue([])
    void enqueueBulkAutotaggerRssFeedItems([{ rss_feed_item_id: randomUUID() }])
    expect(addBulk.mock.calls[0]![0].map(job => job.opts?.delay)).toEqual([CONFIGURED_DELAY_MS])
  })

  it('a content edit starts at once, because it leads to moderation', async () => {
    configureDelay()
    const job = (await enqueueOnPostUpdated(randomUUID(), { contentChanged: true })) as Job
    onTestFinished(() => job.remove().then(() => undefined))
    expect(job.opts.delay).toBeUndefined()
  })
})

describe('the background processor', () => {
  it('fails a job whose row is missing until its last attempt, which ends quietly', async () => {
    const domain = `test-${randomUUID()}` as BackgroundDomain
    const name = `${domain}.work`
    const process = createBackgroundProcessor(
      new Map([
        [
          name,
          {
            job: { name, domain, deferral: 'job' as const, options: {} },
            handle: () => Promise.reject(new ReplicaRowMissingError('post', 'post-id')),
          },
        ],
      ]),
    )
    const attempt = (attemptsMade: number) =>
      process({ name, attemptsMade, opts: { attempts: 3 } } as Job)

    await expect(attempt(0)).rejects.toBeInstanceOf(ReplicaRowMissingError)
    await expect(attempt(2)).resolves.toBeNull()
  })
})

function configureDelay() {
  onTestFinished(
    overrideDynamicConfigFieldsForTest(replicaReadJobsConfig, { delay_ms: CONFIGURED_DELAY_MS }),
  )
}
