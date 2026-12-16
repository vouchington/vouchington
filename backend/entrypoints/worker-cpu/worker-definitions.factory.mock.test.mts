import { beforeAll, describe, expect, it, type Mock, vi } from 'vitest'
import { WORKER_DEFINITIONS } from './worker-definitions.mts'

type WorkerConstructor = typeof import('glide-mq').Worker

const workerMock = vi.hoisted(() => {
  const worker = vi.fn<WorkerConstructor>() as Mock<WorkerConstructor> & WorkerConstructor
  // A worker built with a dedicated command client wraps its close() while it is constructed.
  worker.prototype.close = vi.fn<typeof import('glide-mq').Worker.prototype.close>()
  return worker
})

// Mock the native Worker so definitions cannot consume jobs left by another test.
// The real eval-retention test verifies the queue metadata write against Valkey.
const setGlobalConcurrency = vi.hoisted(() =>
  vi.fn<(limit: number) => Promise<void>>().mockResolvedValue(undefined),
)
vi.mock<typeof import('glide-mq')>(import('glide-mq'), async importOriginal => {
  const actual = await importOriginal()
  class Queue extends actual.Queue {
    override setGlobalConcurrency = setGlobalConcurrency
  }
  return { ...actual, Queue, Worker: workerMock }
})

const definitions = WORKER_DEFINITIONS

describe('worker definitions build every worker through the factory', () => {
  beforeAll(() => {
    // The test setup preloads the data-store factory against the in-memory Worker, so drop it
    // and let each definition's lazy import rebuild the graph on the mock.
    vi.resetModules()
  })

  it.each(definitions.map(definition => [definition.queueName, definition] as const))(
    '%s gets the factory command client and stall budget',
    async (queueName, definition) => {
      setGlobalConcurrency.mockClear()
      if (queueName === 'background') {
        // The IO definition test covers the full handler registry; this test only needs one
        // real domain to inspect the shared worker's factory options.
        const [{ createBackgroundWorker }, { articleSyncHandlers }] = await Promise.all([
          import('../../workers/background/workers/create-worker.mts'),
          import('../../workers/article-sync/workers.mts'),
        ])
        createBackgroundWorker({ handlers: articleSyncHandlers, domains: ['article-sync'] })
      } else {
        await definition.load()
      }

      expect(setGlobalConcurrency.mock.calls).toEqual(
        queueName === 'eval-retention' || queueName === 'community-ban-reconciliation' ? [[1]] : [],
      )
      const call = workerMock.mock.calls.find(([name]) => name === queueName)
      expect(call).toBeDefined()
      expect(call?.[2]).toMatchObject({
        commandClient: expect.anything(),
        maxStalledCount:
          queueName === 'background' || queueName === 'background-cpu' ? 1_000_000 : 2,
      })
    },
  )
})
