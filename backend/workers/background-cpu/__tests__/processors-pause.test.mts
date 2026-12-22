import { randomUUID } from 'node:crypto'
import { createRateLimitError } from '@vouchington/queue-errors'
import { Worker, type Job } from 'glide-mq'
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertPausedQueueDomainControlForTest,
  removeQueueDomainControlsForTest,
} from '@voucha/test-helpers/queue-domain-controls'
import { backgroundCpuQueueConfig, type BackgroundCpuDomain } from '@queues/background-cpu/config'
import type { BackgroundCpuJobDefinition } from '@queues/background-cpu/types'
import { createBackgroundCpuProcessor } from '../processors.mts'

const PAUSE_RECHECK_MS = 1_234

// Synthetic domains keep these pause rows away from registered domains other tests run workers for.
const createdDomains: string[] = []
function newDomain(): BackgroundCpuDomain {
  const domain = `test-${randomUUID()}`
  createdDomains.push(domain)
  return domain as BackgroundCpuDomain
}

function setUp(
  deferral: BackgroundCpuJobDefinition['deferral'],
  domain: BackgroundCpuDomain,
  handled: () => unknown = () => 'handled',
) {
  const definition: BackgroundCpuJobDefinition = {
    name: `${domain}.work`,
    domain,
    deferral,
    options: {},
  }
  const handle = vi.fn<(job: Job) => unknown>(handled)
  const moveToDelayed = vi.fn<(timestamp: number) => Promise<unknown>>(async () => 'delayed')
  const rateLimitGroup = vi.fn<(delayMs: number) => Promise<unknown>>(async () => 'group parked')
  const job = { name: definition.name, groupKey: domain, moveToDelayed, rateLimitGroup }
  const process = createBackgroundCpuProcessor(
    new Map([[definition.name, { job: definition, handle }]]),
  )
  return { run: () => process(job as unknown as Job), handle, moveToDelayed, rateLimitGroup }
}

describe('background-cpu processor domain pause', () => {
  afterAll(() => removeQueueDomainControlsForTest(createdDomains))

  it('parks the whole group of a paused group-deferral domain without running the handler', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(backgroundCpuQueueConfig, {
        pause_recheck_ms: PAUSE_RECHECK_MS,
      }),
    )
    const domain = newDomain()
    await insertPausedQueueDomainControlForTest(domain)
    const { run, handle, moveToDelayed, rateLimitGroup } = setUp('group', domain)

    await expect(run()).resolves.toBe('group parked')
    expect(rateLimitGroup).toHaveBeenCalledExactlyOnceWith(PAUSE_RECHECK_MS)
    expect(moveToDelayed).not.toHaveBeenCalled()
    expect(handle).not.toHaveBeenCalled()
  })

  it('delays only the job of a paused job-deferral domain without running the handler', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(backgroundCpuQueueConfig, {
        pause_recheck_ms: PAUSE_RECHECK_MS,
      }),
    )
    const domain = newDomain()
    await insertPausedQueueDomainControlForTest(domain)
    const { run, handle, moveToDelayed, rateLimitGroup } = setUp('job', domain)
    const before = Date.now()

    await expect(run()).resolves.toBe('delayed')
    expect(moveToDelayed).toHaveBeenCalledOnce()
    expect(moveToDelayed.mock.calls[0]![0]).toBeGreaterThanOrEqual(before + PAUSE_RECHECK_MS)
    expect(rateLimitGroup).not.toHaveBeenCalled()
    expect(handle).not.toHaveBeenCalled()
  })

  it.each(['group', 'job'] as const)(
    'runs the %s handler when its domain is not paused',
    async deferral => {
      const { run, handle, moveToDelayed, rateLimitGroup } = setUp(deferral, newDomain())

      await expect(run()).resolves.toBe('handled')
      expect(handle).toHaveBeenCalledOnce()
      expect(moveToDelayed).not.toHaveBeenCalled()
      expect(rateLimitGroup).not.toHaveBeenCalled()
    },
  )

  it('turns a provider rate limit into the same group deferral, without a provider lane', async () => {
    const { run, rateLimitGroup, moveToDelayed } = setUp('group', newDomain(), () => {
      throw createRateLimitError(5_000, undefined, { RateLimitError: Worker.RateLimitError })
    })

    await expect(run()).resolves.toBe('group parked')
    expect(rateLimitGroup).toHaveBeenCalledExactlyOnceWith(5_000)
    expect(moveToDelayed).not.toHaveBeenCalled()
  })
})
