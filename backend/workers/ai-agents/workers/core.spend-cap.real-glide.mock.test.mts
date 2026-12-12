import { randomUUID } from 'node:crypto'
import { Queue, Worker, type Job } from 'glide-mq'
import { describe, expect, it, vi } from 'vitest'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { workerQueueCommandClient } from '@data-stores/valkey-glide-mq'
import type { AIAgentJobData } from '@queues/ai-agents/types'
import { backgroundCpu as spendCapRechecks } from '@queues/background-cpu/queues'
import {
  processSpendCapRecheckJob,
  registerSpendCapRecheck,
} from '../processors/spend-cap-recheck.mts'
import {
  registerSpendCapDelayedJob,
  releaseSpendCapDelayedJobs,
  spendCapDelayedRegistryKey,
} from '@services/ai-usage'
import { ai_agents } from '@queues/ai-agents/queues'
import { disableSpendCapForTest } from '@voucha/test-helpers/ai-agents-spend-cap'

// This project deliberately restores real GlideMQ instead of the default in-memory worker shim.
vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => importOriginal())

const connection = { connection: workerQueueConnection, prefix: workerQueuePrefix }

function spendCapCoordinatorGeneration(data: unknown): string {
  if (typeof data !== 'object' || data === null || !('generation' in data)) {
    throw new Error('Expected the spend-cap recheck coordinator generation')
  }
  const generation = data.generation
  if (typeof generation !== 'string') {
    throw new Error('Expected the spend-cap recheck coordinator generation')
  }
  return generation
}

describe('daily AI spend-cap coordination with real GlideMQ', () => {
  it('drops missing and stale registry entries while draining', async () => {
    const queueName = `ai_agents_spend_cap_cleanup_${randomUUID()}`
    const day = `test-${randomUUID()}`
    const registryKey = spendCapDelayedRegistryKey(day)
    const queue = new Queue<AIAgentJobData>(queueName, connection)
    try {
      const staleJob = await queue.add('report-judgement', {
        spendCapDelayedDay: `other-${randomUUID()}`,
      } as AIAgentJobData)
      if (!staleJob) throw new Error('Expected stale spend-cap job')
      await workerQueueCommandClient.hset(registryKey, {
        __generation: 'generation-a',
        __mode: 'releasing',
        __release_lease: 'lease-a',
        'job:missing': 'marked',
        [`job:${staleJob.id}`]: 'marked',
      })
      await expect(releaseSpendCapDelayedJobs(day, 'lease-a', queue)).resolves.toEqual({
        released: 0,
        hasPending: false,
        cursor: '0',
      })
      await expect(workerQueueCommandClient.hlen(registryKey)).resolves.toBe(3)
    } finally {
      await workerQueueCommandClient.unlink([registryKey])
      await queue.obliterate({ force: true })
      await queue.close()
    }
  })

  it('registers a real agent job and enqueues its dedicated coordinator', async () => {
    const queueName = `ai_agents_spend_cap_register_${randomUUID()}`
    const day = `${1_000 + Math.floor(Math.random() * 1_000)}-08-16`
    const registryKey = spendCapDelayedRegistryKey(day)
    const queue = new Queue<AIAgentJobData>(queueName, connection)
    try {
      const job = await queue.add('report-judgement', {} as AIAgentJobData)
      if (!job) throw new Error('Expected spend-cap registration job')
      await expect(registerSpendCapRecheck(job, day)).resolves.toBe(true)
      expect(job.data.spendCapDelayedDay).toBe(day)
      const coordinators = await spendCapRechecks.searchJobs({
        name: 'ai-spend-cap.recheck',
        data: { day },
      })
      expect(coordinators).toHaveLength(1)
      const coordinator = coordinators[0]
      if (!coordinator) throw new Error('Expected the spend-cap recheck coordinator')
      const generation = spendCapCoordinatorGeneration(coordinator.data)
      expect(generation).toEqual(expect.any(String))
      expect(coordinator.opts.deduplication).toEqual({
        id: `ai-spend-cap:recheck:${day}:${generation}`,
        mode: 'simple',
      })
    } finally {
      const coordinators = await spendCapRechecks.searchJobs({
        name: 'ai-spend-cap.recheck',
        data: { day },
      })
      await Promise.all(coordinators.map(candidate => candidate.remove()))
      await workerQueueCommandClient.unlink([registryKey])
      await queue.obliterate({ force: true })
      await queue.close()
    }
  })
  it('uses the production release drain when a coordinator owns a release lease', async () => {
    const day = `${3_000 + Math.floor(Math.random() * 6_000)}-08-16`
    const registryKey = spendCapDelayedRegistryKey(day)
    await disableSpendCapForTest()
    const queued = await ai_agents.add('report-judgement', {} as AIAgentJobData, {
      delay: 60 * 60 * 1000,
      jobId: randomUUID(),
    })
    if (!queued) throw new Error('Expected the delayed spend-cap job')
    try {
      const registration = await registerSpendCapDelayedJob(queued, day)
      expect(registration.accepted).toBe(true)
      await expect(queued.getState()).resolves.toBe('delayed')
      const eventsKey = `${workerQueuePrefix ?? 'glide'}:{${ai_agents.name}}:events`
      const tail = await workerQueueCommandClient.xrevrange(
        eventsKey,
        { value: '+' },
        { value: '-' },
        { count: 1 },
      )
      const lastEventId = Object.keys(tail ?? {})[0] ?? '0-0'
      const job = {
        data: { day, generation: registration.generation },
        moveToDelayed: async () => undefined,
        updateData: async () => undefined,
      } as unknown as Job<{ day: string; generation: string }>

      await expect(processSpendCapRecheckJob(job)).resolves.toBeUndefined()

      await expect(workerQueueCommandClient.hlen(registryKey)).resolves.toBe(0)
      // The release script records the delay being cleared even if another worker has
      // already advanced the job from prioritized to waiting.
      const events = await workerQueueCommandClient.xrange(
        eventsKey,
        { value: lastEventId, isInclusive: false },
        { value: '+' },
      )
      expect(Object.values(events ?? {}).map(fields => Object.fromEntries(fields))).toContainEqual({
        event: 'delay-changed',
        jobId: queued.id,
        delay: '0',
      })
    } finally {
      await workerQueueCommandClient.unlink([registryKey])
      await queued.remove().catch(() => undefined)
    }
  })
  it('runs a dedicated coordinator while the spend queue is RPM-limited', async () => {
    const spendQueueName = `spend_limited_${randomUUID()}`
    const coordinatorQueueName = `spend_recheck_${randomUUID()}`
    const spendQueue = new Queue(spendQueueName, connection)
    const coordinatorQueue = new Queue(coordinatorQueueName, connection)
    const processedSpendIds: string[] = []
    const processedCoordinatorIds: string[] = []
    const spendProcessed = Promise.withResolvers<void>()
    const coordinatorProcessed = Promise.withResolvers<void>()
    const spendWorker = new Worker(
      spendQueueName,
      async (job: Job) => {
        processedSpendIds.push(job.id)
        spendProcessed.resolve()
      },
      { ...connection, blockTimeout: 1000, limiter: { max: 1, duration: 60_000 } },
    )
    const coordinatorWorker = new Worker(
      coordinatorQueueName,
      async (job: Job) => {
        processedCoordinatorIds.push(job.id)
        coordinatorProcessed.resolve()
      },
      { ...connection, blockTimeout: 1000 },
    )

    try {
      const first = await spendQueue.add('spend', {})
      await spendQueue.add('spend', {})
      const coordinator = await coordinatorQueue.add('recheck', {})
      if (!first || !coordinator) throw new Error('Expected limiter test jobs')

      await spendProcessed.promise
      await coordinatorProcessed.promise
      expect(processedSpendIds).toContain(first.id)
      expect(processedCoordinatorIds).toContain(coordinator.id)
      expect(processedSpendIds).toHaveLength(1)
    } finally {
      await Promise.all([spendWorker.close(true), coordinatorWorker.close(true)])
      await Promise.all([
        spendQueue.obliterate({ force: true }),
        coordinatorQueue.obliterate({ force: true }),
      ])
      await Promise.all([spendQueue.close(), coordinatorQueue.close()])
    }
  })

  it('accepts a successor generation while the prior coordinator is active', async () => {
    const queueName = `spend_recheck_generation_${randomUUID()}`
    const day = `test-${randomUUID()}`
    const queue = new Queue(queueName, connection)
    let releasePriorCoordinator: (() => void) | undefined
    const priorCoordinatorReleased = new Promise<void>(resolve => {
      releasePriorCoordinator = resolve
    })
    let markPriorCoordinatorActive: (() => void) | undefined
    const priorCoordinatorActive = new Promise<void>(resolve => {
      markPriorCoordinatorActive = resolve
    })
    const worker = new Worker(
      queueName,
      async (job: Job<{ generation: string }>) => {
        if (job.data.generation === 'generation-a') {
          markPriorCoordinatorActive?.()
          await priorCoordinatorReleased
        }
      },
      { ...connection, blockTimeout: 1000 },
    )

    try {
      const priorCoordinator = await queue.add(
        'recheck',
        { generation: 'generation-a' },
        {
          deduplication: {
            id: `ai-spend-cap:recheck:${day}:generation-a`,
            mode: 'simple',
          },
        },
      )
      if (!priorCoordinator) throw new Error('Expected prior-generation coordinator')

      await priorCoordinatorActive
      await expect(priorCoordinator.getState()).resolves.toBe('active')

      const successorCoordinator = await queue.add(
        'recheck',
        { generation: 'generation-b' },
        {
          deduplication: {
            id: `ai-spend-cap:recheck:${day}:generation-b`,
            mode: 'simple',
          },
        },
      )
      if (!successorCoordinator) throw new Error('Expected successor-generation coordinator')

      expect(successorCoordinator.id).not.toBe(priorCoordinator.id)
      await expect(successorCoordinator.getState()).resolves.toBe('waiting')
    } finally {
      releasePriorCoordinator?.()
      await worker.close(true)
      await queue.obliterate({ force: true })
      await queue.close()
    }
  })
})
