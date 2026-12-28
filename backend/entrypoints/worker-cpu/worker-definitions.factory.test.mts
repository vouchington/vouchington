import { describe, expect, it, type Mock, vi } from 'vitest'
import { WORKER_DEFINITIONS } from './worker-definitions.mts'

type WorkerConstructor = typeof import('glide-mq').Worker

// This isolated project has no shared worker preload. Spy on the exports
// that the runtime already imports through the in-memory GlideMQ adapter.
const sdk = await import('glide-mq')
const workerMock = vi.fn<WorkerConstructor>() as Mock<WorkerConstructor> & WorkerConstructor
// Workers with dedicated command clients wrap close() during construction.
workerMock.prototype.close = vi.fn<typeof sdk.Worker.prototype.close>()
const setGlobalConcurrency = vi.fn<(limit: number) => Promise<void>>().mockResolvedValue(undefined)
vi.spyOn(sdk, 'Worker').mockImplementation(workerMock)
class Queue extends sdk.Queue {
  override setGlobalConcurrency = setGlobalConcurrency
}
vi.spyOn(sdk, 'Queue').mockImplementation(Queue)

// Import the agent processor graph during collection, before exercising the
// lazy definition. The worker itself is constructed by definition.load().
await import('../../workers/ai-agents/workers/core.mts')

const definitions = WORKER_DEFINITIONS

describe('worker definitions build every worker through the factory', () => {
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

      expect(setGlobalConcurrency).not.toHaveBeenCalled()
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
