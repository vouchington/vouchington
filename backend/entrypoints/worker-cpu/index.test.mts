import { afterAll, describe, expect, it, vi } from 'vitest'
import type { WorkerRuntime, WorkerRuntimeConfig } from '@backend/worker-runtime'
import { initializeWorkerRuntime } from './runtime.mts'
import { SCHEDULE_DEFINITIONS } from './schedule-definitions.mts'
import { WORKER_DEFINITIONS } from './worker-definitions.mts'
import { SQS_CONSUMER_DEFINITIONS } from './sqs-consumer-definitions.mts'

describe('worker-cpu runtime bootstrap', () => {
  it('binds CPU definitions and process hooks to the shared lifecycle', async () => {
    let capturedConfig: WorkerRuntimeConfig | undefined
    let nativeShutdownCalls = 0
    let heartbeatCalls = 0
    const expectedRuntime: WorkerRuntime = {
      workers: [],
      sqsConsumers: [],
      startWorkerRuntime: async () => {},
    }

    const runtime = await initializeWorkerRuntime({
      initializeWorkerRuntime: async config => {
        capturedConfig = config
        return expectedRuntime
      },
      registerNativeAddonShutdown: () => {
        nativeShutdownCalls += 1
      },
      startGrafanaHeartbeat: () => {
        heartbeatCalls += 1
        return () => {}
      },
    })

    expect(runtime).toBe(expectedRuntime)
    expect(capturedConfig?.workerDefinitions).toBe(WORKER_DEFINITIONS)
    expect(capturedConfig?.sqsConsumerDefinitions).toBe(SQS_CONSUMER_DEFINITIONS)
    expect(capturedConfig?.scheduleDefinitions).toBe(SCHEDULE_DEFINITIONS)

    capturedConfig?.hooks?.afterLoad?.()
    capturedConfig?.hooks?.afterSuccessfulStart?.()
    expect(nativeShutdownCalls).toBe(1)
    expect(heartbeatCalls).toBe(1)
  })
})

describe('worker-cpu entrypoint wrapper', () => {
  afterAll(() => {
    // The runtime closes its universal heartbeat worker; later files need a fresh singleton.
    vi.resetModules()
  })

  it('exposes worker collections without starting the runtime', async () => {
    const originalQueues = process.env.QUEUES

    try {
      process.env.QUEUES = [...WORKER_DEFINITIONS, ...SQS_CONSUMER_DEFINITIONS]
        .map(definition => `-${definition.queueName}`)
        .join(',')

      const entrypoint = await import('./index.mts')

      try {
        // The universal heartbeat remains when every configured queue is disabled.
        expect(entrypoint.default).toHaveLength(1)
        expect(entrypoint.startWorkerRuntime).toBeTypeOf('function')
        expect(entrypoint.sqsConsumers).toEqual([])
      } finally {
        await Promise.all(entrypoint.default.map(worker => worker.close()))
        await Promise.all(entrypoint.sqsConsumers.map(consumer => consumer.close()))
      }
    } finally {
      if (originalQueues === undefined) {
        delete process.env.QUEUES
      } else {
        process.env.QUEUES = originalQueues
      }
    }
  })
})
