import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { afterEach, describe, expect, it } from 'vitest'
import { PRIORITY_DEFAULT } from './config.mts'
import { enqueueLanguageDetection, enqueueRssFeedItemsLanguageDetection } from './enqueues.mts'
import { backgroundCpu } from '@queues/background-cpu/queues'
import type { LanguageDetectionEntityType } from './types.mts'

const ENTITY_TYPES = [
  'post',
  'crawl',
  'community',
  'user',
  'topic',
] satisfies LanguageDetectionEntityType[]

describe('language-detection enqueues', () => {
  const ownedJobs: string[] = []
  afterEach(async () => {
    await Promise.all(
      ownedJobs.splice(0).map(async id => {
        const job = await backgroundCpu.getJob(id)
        await job?.remove()
      }),
    )
  })

  it('enqueues one RSS item job per batch of ids', async () => {
    const batches = [[randomUUID(), randomUUID()], [randomUUID()]]

    const jobs = await enqueueRssFeedItemsLanguageDetection(batches)
    ownedJobs.push(...jobs.map(job => job.id))

    expect(jobs.map(job => job.data)).toEqual(batches.map(ids => ({ ids })))
    for (const job of jobs) {
      expect(job.name).toBe('content-analysis.rss_feed_items')
      expect(job.opts).toMatchObject({
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
        delay: 5000,
        priority: PRIORITY_DEFAULT,
      })
    }
  })

  it.each(ENTITY_TYPES)('enqueues %s jobs through the shared enqueue helper', async entityType => {
    const id = randomUUID()

    const job = await enqueueLanguageDetection(entityType, id)
    assert(job)
    ownedJobs.push(job.id)

    expect(job.name).toBe(`content-analysis.${entityType}`)
    expect(job.data).toEqual({ id })
    expect(job.opts).toMatchObject({
      attempts: 3,
      backoff: { type: 'exponential', delay: 5000, jitter: 0.5 },
      delay: 5000,
      priority: PRIORITY_DEFAULT,
      removeOnComplete: 100,
      removeOnFail: 100,
      deduplication: {
        id: `content-analysis:language:${entityType}:${id}`,
        mode: 'debounce',
      },
    })
  })

  it('keeps caller priority overrides', async () => {
    const id = randomUUID()

    const job = await enqueueLanguageDetection('post', id, 3)
    assert(job)
    ownedJobs.push(job.id)

    expect(job.opts.priority).toBe(3)
  })
})
