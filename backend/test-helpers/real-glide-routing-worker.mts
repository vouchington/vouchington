import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach } from 'vitest'
import { Queue, QueueEvents, type Worker } from 'glide-mq'
import { workerQueueConnection, workerQueuePrefix } from '@data-stores/valkey-core/glide-mq-client'
import { closeAndUnregisterGlideMQInstance } from '@data-stores/valkey-glide-mq'

type RoutingWorkerOptions<TDomain extends string> = {
  domains: readonly TDomain[]
  prefix: string
  concurrency: number
  blockTimeout: number
  promotionInterval: number
}

/**
 * One production worker per test over an isolated key prefix, with its queue and events, closed
 * after the test once every tracked mutation settles. The caller passes the queue name, the domains
 * a worker serves by default, and the worker package's production factory, which this shared
 * helper cannot import.
 */
export function useRealGlideRoutingWorker<TDomain extends string, TWorker extends Worker>(options: {
  queueName: string
  defaultDomains: readonly TDomain[]
  createWorker: (options: RoutingWorkerOptions<TDomain>) => TWorker
}) {
  const { queueName, defaultDomains, createWorker } = options
  let ownedQueue: Queue | undefined
  let ownedWorker: TWorker | undefined
  let ownedEvents: QueueEvents | undefined
  let cleanup: () => Promise<void>
  let mutations: Promise<unknown>[]
  beforeEach(context => {
    mutations = []
    let closing: Promise<void> | undefined
    cleanup = () =>
      (closing ??= (async () => {
        await using closingResources = new AsyncDisposableStack()
        closingResources.defer(() => {
          ownedWorker = undefined
          ownedQueue = undefined
          ownedEvents = undefined
        })
        closingResources.defer(async () => {
          await ownedQueue?.close()
        })
        closingResources.defer(async () => {
          await ownedQueue?.obliterate({ force: true })
        })
        closingResources.defer(async () => {
          await ownedEvents?.close()
        })
        closingResources.defer(async () => {
          if (ownedWorker) await closeAndUnregisterGlideMQInstance(ownedWorker)
        })
        await Promise.allSettled(mutations)
      })())
    context.onTestFinished(cleanup)
  })
  afterEach(() => cleanup())

  function trackMutation<T>(signal: AbortSignal, start: () => Promise<T>): Promise<T> {
    signal.throwIfAborted()
    const operation = start()
    mutations.push(operation)
    return operation
  }

  async function startWorker(signal: AbortSignal, domains: readonly TDomain[] = defaultDomains) {
    signal.throwIfAborted()
    const prefix = `${workerQueuePrefix}-${queueName}-routing-${randomUUID()}`
    ownedQueue = new Queue(queueName, { connection: workerQueueConnection, prefix })
    ownedEvents = new QueueEvents(queueName, {
      connection: workerQueueConnection,
      prefix,
      lastEventId: '0',
      blockTimeout: 100,
    })
    ownedWorker = createWorker({
      domains,
      prefix,
      concurrency: 1,
      blockTimeout: 100,
      promotionInterval: 100,
    })
    ownedWorker.on('error', () => undefined)
    await Promise.all([ownedWorker.waitUntilReady(), ownedEvents.waitUntilReady()])
    signal.throwIfAborted()
    return { queue: ownedQueue, events: ownedEvents, worker: ownedWorker }
  }

  return {
    trackMutation,
    startWorker,
    close: () => cleanup?.() ?? Promise.resolve(),
  }
}
