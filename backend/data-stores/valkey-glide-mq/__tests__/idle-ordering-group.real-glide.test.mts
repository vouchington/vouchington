import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { Queue, Worker, type Job } from 'glide-mq'
import { describe, expect, it } from 'vitest'
import { workerQueueConnection } from '@data-stores/valkey-core/glide-mq-client'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { workerQueueCommandClient as client } from '../glide-mq-shared-client.mts'
import { wakeIdleOrderingGroup } from '../idle-ordering-group.mts'

describe('idle ordering group recovery', () => {
  // no-mistakes-timeout-reason: a killed process must lose its native lock before redispatch
  it('wakes an eligible vote head stranded after a killed worker is reclaimed', async () => {
    const name = 'background'
    const prefix = randomUUID()
    const base = `${prefix}:{${name}}`
    const key = 'vote-aggregation'
    const group = `${base}:group:${key}`
    const options = {
      connection: workerQueueConnection,
      prefix,
      lockDuration: 1000,
      stalledInterval: 1000,
      promotionInterval: 100,
      blockTimeout: 100,
    }
    const queue = new Queue(name, { connection: workerQueueConnection, prefix })
    const add = (jobName: string) =>
      queue.add(jobName, {}, { priority: 10, ordering: { key, concurrency: 10 } })
    const child = fork(new URL('./killable-worker.mts', import.meta.url), { execArgv: [] })
    const release = Promise.withResolvers<void>()
    let worker: Worker | undefined
    try {
      const first = await add('first')
      const started = once(child, 'message', { signal: AbortSignal.timeout(4000) })
      child.send({ name, options })
      expect((await started)[0]).toBe(first?.id)
      const exit = once(child, 'exit', { signal: AbortSignal.timeout(4000) })
      child.kill('SIGKILL')
      expect(await exit).toEqual([null, 'SIGKILL'])

      const reclaimed = Promise.withResolvers<void>()
      const completed = Promise.withResolvers<void>()
      const seen: string[] = []
      worker = new Worker(
        name,
        async (job: Job) => {
          seen.push(job.name)
          if (job.name === 'first') {
            reclaimed.resolve()
            await release.promise
          }
        },
        { ...options, concurrency: 2 },
      )
      worker.on('completed', job => {
        if (job.name === 'first') completed.resolve()
      })
      await waitForRealGlideEvent(reclaimed.promise, 'reclaim killed worker')
      // Model a debounce burst with hash fields only. Park seq 131 before the
      // replacements close the gap. The last completion consumes just 128 skips.
      await client.hset(`${base}:ordering`, { [key]: '130' })
      const head = await add('head')
      await expect.poll(() => head?.getState()).toBe('group-waiting')
      await client.hset(
        group,
        Object.fromEntries(Array.from({ length: 129 }, (_, i) => [`skip:${i + 2}`, '1'])),
      )
      expect(await wakeIdleOrderingGroup(name, key, prefix)).toBe(0)
      release.resolve()
      await waitForRealGlideEvent(completed.promise, 'last slot release')
      const later = await add('later')
      await expect.poll(() => later?.getState()).toBe('group-waiting')
      expect(await client.hget(group, 'active')).toBe('0')
      expect(await client.hget(group, 'nextSeq')).toBe('131')
      expect(await head?.getState()).toBe('group-waiting')
      const resumeAt = Date.now() + 60_000
      await client.zadd(`${base}:ratelimited`, { [key]: resumeAt })
      expect(await wakeIdleOrderingGroup(name, key, prefix)).toBe(0)
      expect(await client.zscore(`${base}:ratelimited`, key)).toBe(resumeAt)
      await client.zrem(`${base}:ratelimited`, [key])
      expect(await wakeIdleOrderingGroup(name, key, prefix)).toBe(1)
      await expect.poll(() => head?.getState()).toBe('completed')
      await expect.poll(() => later?.getState()).toBe('completed')
      expect(seen.toSorted()).toEqual(['first', 'head', 'later'])
    } finally {
      release.resolve()
      if (!child.killed) child.kill('SIGKILL')
      await worker?.close(true)
      await queue.obliterate({ force: true })
      await queue.close()
    }
  }, 15000)
})
