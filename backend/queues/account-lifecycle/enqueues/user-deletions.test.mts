import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { readEnqueuedJob } from '../../../test-helpers/queue-jobs.mts'
import {
  enqueueRecoverUserDeletions,
  enqueueSweepDeletedUserBallots,
  enqueueUserDeletion,
} from './user-deletions.mts'
import { background } from '@queues/background/queues'

describe('user-deletions enqueues', () => {
  it('uses the request and processing attempt as the stable job identity', async () => {
    const data = { requestId: randomUUID(), processingAttemptId: randomUUID() }
    const expectedId = `user-deletion__${data.requestId}__${data.processingAttemptId}`

    await enqueueUserDeletion(data)

    await expect(readEnqueuedJob(background, { id: expectedId })).resolves.toMatchObject({
      id: expectedId,
      name: 'account-lifecycle.processUserDeletion',
      data,
      opts: {
        deduplication: { id: expectedId, mode: 'simple' },
        priority: 10,
        lockDuration: 600_000,
        ordering: { key: 'account-lifecycle', concurrency: 2 },
      },
    })
  })

  it('delays a leased-attempt successor without adding scheduling data to its payload', async () => {
    const data = {
      requestId: randomUUID(),
      processingAttemptId: randomUUID(),
      delayMs: 60_000,
    }
    const expectedId = `user-deletion__${data.requestId}__${data.processingAttemptId}`

    await enqueueUserDeletion(data)

    await expect(readEnqueuedJob(background, { id: expectedId })).resolves.toMatchObject({
      data: { requestId: data.requestId, processingAttemptId: data.processingAttemptId },
      opts: { delay: 60_000 },
    })
  })

  it('deduplicates recovery dispatches within the recovery window', async () => {
    vi.useFakeTimers({ now: new Date('2026-09-07T12:02:00Z') })
    try {
      const first = await enqueueRecoverUserDeletions()
      const second = await enqueueRecoverUserDeletions()

      expect(first).not.toBeNull()
      expect(second).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('enqueues and deduplicates deleted-user ballot sweeps within the sweep window', async () => {
    onTestFinished(() => {
      vi.restoreAllMocks()
    })
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-07T12:02:00Z'))

    const first = await enqueueSweepDeletedUserBallots()
    const second = await enqueueSweepDeletedUserBallots()

    expect(first).not.toBeNull()
    expect(second).toBeNull()
    await expect(readEnqueuedJob(background, first)).resolves.toMatchObject({
      name: 'account-lifecycle.sweepDeletedUserBallots',
      data: {},
      opts: {
        priority: 100,
        lockDuration: 600_000,
        ordering: { key: 'account-lifecycle', concurrency: 2 },
        deduplication: {
          id: 'deleted-user-ballot-sweep',
          mode: 'throttle',
          ttl: 300_000,
        },
      },
    })
  })
})
