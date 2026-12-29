import { Queue } from 'glide-mq'
import { afterEach, describe, expect, it } from 'vitest'
import { promoteDelayedJobs, readAllQueueJobs } from './queue-jobs.mts'

describe('promoteDelayedJobs', () => {
  // No worker is attached to these queues, so a released job stays `waiting` where it can be read.
  const queues: Queue[] = []

  function newQueue(): Queue {
    const queue = new Queue(`promote-delayed-${crypto.randomUUID()}`, {})
    queues.push(queue)
    return queue
  }

  afterEach(async () => {
    await Promise.all(queues.splice(0).map(queue => queue.obliterate({ force: true })))
  })

  function promoteOne(promote: () => Promise<void>) {
    return promoteDelayedJobs({
      name: 'race',
      searchJobs: async () => [{ id: '1', opts: {}, getState: async () => 'delayed', promote }],
    })
  }

  it.each(['not_delayed', 'not_found'])('ignores a promotion race (%s)', async message => {
    await expect(
      promoteOne(async () => {
        throw new Error(message)
      }),
    ).resolves.toBe(0)
  })

  it('propagates unexpected promotion failures', async () => {
    const failure = new Error('queue unavailable')
    await expect(
      promoteOne(async () => {
        throw failure
      }),
    ).rejects.toBe(failure)
  })

  it('only treats rejected promotions as races', async () => {
    const failure = new Error('not_found')
    await expect(
      promoteOne(() => {
        throw failure
      }),
    ).rejects.toBe(failure)
  })

  it('releases a job parked by the delay option', async () => {
    const queue = newQueue()
    const job = await queue.add('later', { n: 1 }, { delay: 60_000 })

    await expect(promoteDelayedJobs(queue)).resolves.toBe(1)

    expect(await (await queue.getJob(job!.id))!.getState()).toBe('waiting')
  })

  it('leaves a prioritized job alone even though the queue reports it as delayed', async () => {
    const queue = newQueue()
    const job = await queue.add('urgent', { n: 1 }, { priority: 5 })

    expect(await queue.getJobs('delayed')).toHaveLength(1)
    await expect(promoteDelayedJobs(queue)).resolves.toBe(0)

    expect(await (await queue.getJob(job!.id))!.getState()).toBe('prioritized')
  })

  it('promotes only the jobs matching the name and data filter', async () => {
    const queue = newQueue()
    const wanted = await queue.add('recompute', { id: 'a' }, { delay: 60_000 })
    await queue.add('recompute', { id: 'b' }, { delay: 60_000 })
    await queue.add('other', { id: 'a' }, { delay: 60_000 })

    await expect(promoteDelayedJobs(queue, { name: 'recompute', data: { id: 'a' } })).resolves.toBe(
      1,
    )

    expect(await (await queue.getJob(wanted!.id))!.getState()).toBe('waiting')
    expect(await queue.getJobs('delayed')).toHaveLength(2)
  })

  it('ends the throttle window of a promoted job so the next enqueue is accepted', async () => {
    const queue = newQueue()
    const deduplication = { id: 'recompute-1', mode: 'throttle' as const, ttl: 5_000 }
    await queue.add('recompute', {}, { delay: 6_000, deduplication })
    await expect(queue.add('recompute', {}, { delay: 6_000, deduplication })).resolves.toBeNull()

    await promoteDelayedJobs(queue)

    await expect(
      queue.add('recompute', {}, { delay: 6_000, deduplication }),
    ).resolves.not.toBeNull()
  })

  it('keeps the window of a job that is not the one being promoted', async () => {
    const queue = newQueue()
    const deduplication = { id: 'recompute-2', mode: 'throttle' as const, ttl: 5_000 }
    await queue.add('recompute', { n: 1 }, { delay: 6_000, deduplication })
    await queue.add('other', { n: 2 }, { delay: 6_000 })

    await promoteDelayedJobs(queue, { name: 'other' })

    await expect(queue.add('recompute', { n: 3 }, { deduplication })).resolves.toBeNull()
  })

  it('reports zero when nothing is delayed', async () => {
    await expect(promoteDelayedJobs(newQueue())).resolves.toBe(0)
  })
})

describe('readAllQueueJobs', () => {
  it('counts a prioritized job once across promotion even when state reads miss it', async () => {
    const queue = new Queue(`promotion-${crypto.randomUUID()}`, {})
    try {
      const job = await queue.add('urgent', {}, { priority: 5, delay: 60_000 })
      const waiting = await queue.getJobs('waiting')
      expect((await readAllQueueJobs(queue)).map(row => row.id)).toEqual([job!.id])

      await job!.promote()
      const delayed = await queue.getJobs('delayed')

      expect([...waiting, ...delayed]).toHaveLength(0)
      expect((await queue.getJobs('waiting')).map(row => row.id)).toEqual([job!.id])
      expect((await readAllQueueJobs(queue)).map(row => row.id)).toEqual([job!.id])
    } finally {
      await queue.obliterate({ force: true })
      await queue.close()
    }
  })

  it('orders jobs added in one millisecond by their numeric counter id, not as strings', async () => {
    const jobs = await readAllQueueJobs({
      searchJobs: async () => [
        { id: '10', timestamp: 5 },
        { id: '9', timestamp: 5 },
        { id: 'custom', timestamp: 5 },
        { id: '100', timestamp: 6 },
        { id: '99', timestamp: 6 },
        { id: '10', timestamp: 5 },
      ],
    })

    expect(jobs.map(job => job.id)).toEqual(['9', '10', 'custom', '99', '100'])
  })
})
