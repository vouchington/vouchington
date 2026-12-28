import { Queue, Worker, type Job } from 'glide-mq'
import { describe, expect, it } from 'vitest'
import { workerQueueConnection } from '@data-stores/valkey-core/glide-mq-client'
import { readAllQueueJobs } from '@voucha/test-helpers/queue-jobs'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'

describe('readAllQueueJobs', () => {
  it('reads an ordered rerun while a worker has parked it behind the automatic job', async () => {
    const options = { connection: workerQueueConnection, prefix: crypto.randomUUID() }
    const queue = new Queue('ai_agents', options)
    const ordered = { priority: 9, ordering: { key: 'appeal', concurrency: 1 } }
    const release = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const barrier = Promise.withResolvers<void>()
    let worker: Worker | undefined
    try {
      const automatic = await queue.add('automatic', {}, ordered)
      const rerun = await queue.add('rerun', {}, ordered)
      // Lower priority means the worker attempts both ordered jobs before reaching this one.
      await queue.add('barrier', {}, { priority: 100 })
      worker = new Worker(
        queue.name,
        async (job: Job) => {
          if (job.name === 'automatic') {
            started.resolve()
            await release.promise
          }
          if (job.name === 'barrier') barrier.resolve()
        },
        { ...options, concurrency: 2 },
      )
      await waitForRealGlideEvent(
        Promise.all([started.promise, barrier.promise]),
        'ordered dispatch',
      )
      expect(await automatic?.getState()).toBe('active')
      expect(await rerun?.getState()).toBe('group-waiting')
      const jobs = await readAllQueueJobs(queue)
      expect(jobs.map(job => job.name)).toEqual(['automatic', 'rerun', 'barrier'])
    } finally {
      release.resolve()
      await worker?.close()
      await queue.obliterate({ force: true })
      await queue.close()
    }
  })
})
