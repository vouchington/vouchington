import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as glideMq from '@data-stores/valkey-glide-mq'
import { BACKGROUND_CPU_HANDLERS } from '../processors/handlers.mts'
import { createBackgroundCpuWorker } from '../workers/create-worker.mts'

// An isolated prefix keeps the worker away from the shared `background-cpu` queue's jobs.
async function startedConcurrency(): Promise<number | undefined> {
  const createWorker = vi.spyOn(glideMq, 'createWorker')
  const worker = createBackgroundCpuWorker({
    handlers: BACKGROUND_CPU_HANDLERS,
    domains: ['ai-spend-cap'],
    prefix: `create_cpu_worker_${randomUUID().replaceAll('-', '')}`,
  })
  await glideMq.closeAndUnregisterGlideMQInstance(worker)
  return createWorker.mock.calls[0]?.[2]?.concurrency
}

describe('shared CPU worker job limit', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it.each([
    { environment: 'staging', expected: 8 },
    { environment: 'production', expected: 45 },
  ])('runs $expected jobs at once in $environment', async ({ environment, expected }) => {
    vi.stubEnv('ENVIRONMENT', environment)

    expect(await startedConcurrency()).toBe(expected)
  })
})
