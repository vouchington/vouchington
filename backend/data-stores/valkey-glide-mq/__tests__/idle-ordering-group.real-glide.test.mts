import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { Queue, Worker, type Job } from 'glide-mq'
import { describe, expect, it, vi } from 'vitest'
import { workerQueueConnection } from '@data-stores/valkey-core/glide-mq-client'
import { waitForRealGlideEvent } from '@voucha/test-helpers/real-glide-terminal-deadline'
import { workerQueueCommandClient as client } from '../glide-mq-shared-client.mts'
import { wakeIdleOrderingGroup, watchIdleOrderingGroup } from '../idle-ordering-group.mts'

describe('idle ordering group recovery', () => {
  it('rechecks a newly idle lane after 30 seconds and cancels the next check on stop', async () => {
    const prefix = randomUUID()
    const base = `${prefix}:{background}`
    const key = 'vote-aggregation'
    const group = `${base}:group:${key}`
    const parked = `${base}:groupq:${key}`
    const scheduled = `${base}:ratelimited`
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    // Scheduling the next check signals that the Valkey script has settled.
    let armed = Promise.withResolvers<void>()
    const fakeTimeout = globalThis.setTimeout
    const timer = vi.spyOn(globalThis, 'setTimeout').mockImplementation(
      new Proxy(fakeTimeout, {
        apply(target, receiver, args) {
          const handle = Reflect.apply(target, receiver, args)
          if (args[1] === 30_000) armed.resolve()
          return handle
        },
      }),
    )
    const stop = watchIdleOrderingGroup('background', key, prefix)
    try {
      // Let the startup check finish before stranding the head.
      await waitForRealGlideEvent(armed.promise, 'startup check')
      await client.hset(group, { nextSeq: '1', active: '0' })
      await client.zadd(parked, { head: 1 })
      vi.advanceTimersByTime(29_999)
      expect(vi.getTimerCount()).toBe(1)
      expect(await client.zscore(scheduled, key)).toBeNull()
      armed = Promise.withResolvers<void>()
      vi.advanceTimersByTime(1)
      await waitForRealGlideEvent(armed.promise, 'periodic check')
      expect(await client.zscore(scheduled, key)).toBe(0)
    } finally {
      await stop()
      try {
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        timer.mockRestore()
        vi.useRealTimers()
        await client.unlink([group, parked, scheduled])
      }
    }
  })

  // no-mistakes-timeout-reason: a killed process must lose its native lock before redispatch
  it('recovers a stranded vote head on watcher startup after a killed worker is reclaimed', async () => {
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
    const child = fork(
      new URL('../../../test-helpers/killable-glide-worker.mts', import.meta.url),
      {
        execArgv: [],
      },
    )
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
      const completions = new Map(
        ['first', 'head', 'later', 'after-head', 'after-later'].map(
          jobName => [jobName, Promise.withResolvers<void>()] as const,
        ),
      )
      const completed = (jobName: string) =>
        waitForRealGlideEvent(completions.get(jobName)!.promise, jobName)
      const barrier = async (jobName: string) => {
        await queue.add(jobName, {}, { priority: 2048 })
        await completed(jobName)
      }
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
        completions.get(job.name)?.resolve()
      })
      await waitForRealGlideEvent(reclaimed.promise, 'reclaim killed worker')
      // Model a debounce burst with hash fields only. Park seq 131 before the
      // replacements close the gap. The last completion consumes just 128 skips.
      await client.hset(`${base}:ordering`, { [key]: '130' })
      const head = await add('head')
      await barrier('after-head')
      expect(await head?.getState()).toBe('group-waiting')
      await client.hset(
        group,
        Object.fromEntries(Array.from({ length: 129 }, (_, i) => [`skip:${i + 2}`, '1'])),
      )
      expect(await wakeIdleOrderingGroup(name, key, prefix)).toBe(0)
      release.resolve()
      await completed('first')
      const later = await add('later')
      await barrier('after-later')
      expect(await later?.getState()).toBe('group-waiting')
      expect(await client.hget(group, 'active')).toBe('0')
      expect(await client.hget(group, 'nextSeq')).toBe('131')
      expect(await head?.getState()).toBe('group-waiting')
      const resumeAt = Date.now() + 60_000
      await client.zadd(`${base}:ratelimited`, { [key]: resumeAt })
      expect(await wakeIdleOrderingGroup(name, key, prefix)).toBe(0)
      expect(await client.zscore(`${base}:ratelimited`, key)).toBe(resumeAt)
      await client.zrem(`${base}:ratelimited`, [key])
      const stop = watchIdleOrderingGroup(name, key, prefix)
      await stop()
      await completed('head')
      expect(await head?.getState()).toBe('completed')
      await completed('later')
      expect(await later?.getState()).toBe('completed')
      expect(seen.toSorted()).toEqual(['after-head', 'after-later', 'first', 'head', 'later'])
    } finally {
      release.resolve()
      if (!child.killed) child.kill('SIGKILL')
      await worker?.close(true)
      await queue.obliterate({ force: true })
      await queue.close()
    }
  }, 15000)
})
