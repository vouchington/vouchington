import { randomUUID } from 'node:crypto'
import type { Job } from 'glide-mq'
import { afterAll, describe, expect, it, onTestFinished, vi } from 'vitest'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  insertPausedQueueDomainControlForTest,
  removeQueueDomainControlsForTest,
} from '@voucha/test-helpers/queue-domain-controls'
import { backgroundQueueConfig, type BackgroundDomain } from '@queues/background/config'
import type { BackgroundJobDefinition } from '@queues/background/types'
import { createBackgroundProcessor } from '../processors.mts'

const PAUSE_RECHECK_MS = 1_234

// Synthetic domains keep these pause rows away from registered domains other tests run workers for.
const createdDomains: string[] = []
function newDomain(): BackgroundDomain {
  const domain = `test-${randomUUID()}`
  createdDomains.push(domain)
  return domain as BackgroundDomain
}

function setUp(deferral: BackgroundJobDefinition['deferral'], domain: BackgroundDomain) {
  const definition: BackgroundJobDefinition = {
    name: `${domain}.work`,
    domain,
    deferral,
    options: {},
  }
  const handle = vi.fn<(job: Job) => unknown>(() => 'handled')
  const moveToDelayed = vi.fn<(timestamp: number) => Promise<unknown>>(async () => 'delayed')
  const rateLimitGroup = vi.fn<(delayMs: number) => Promise<unknown>>(async () => 'group parked')
  const job = { name: definition.name, groupKey: domain, moveToDelayed, rateLimitGroup }
  const process = createBackgroundProcessor(
    new Map([[definition.name, { job: definition, handle }]]),
  )
  return { run: () => process(job as unknown as Job), handle, moveToDelayed, rateLimitGroup }
}

describe('background processor domain pause', () => {
  afterAll(() => removeQueueDomainControlsForTest(createdDomains))

  it('parks the whole group of a paused group-deferral domain without running the handler', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(backgroundQueueConfig, {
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
      overrideDynamicConfigFieldsForTest(backgroundQueueConfig, {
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

  it('runs the handler when its domain is not paused', async () => {
    const { run, handle, moveToDelayed, rateLimitGroup } = setUp('group', newDomain())

    await expect(run()).resolves.toBe('handled')
    expect(handle).toHaveBeenCalledOnce()
    expect(moveToDelayed).not.toHaveBeenCalled()
    expect(rateLimitGroup).not.toHaveBeenCalled()
  })
})
