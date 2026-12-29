import { describe, expect, it, vi } from 'vitest'
import { readAllQueueJobs, readEnqueuedJob } from '../../../test-helpers/queue-jobs.mts'
import { enqueueRecoverStripeEvents, enqueueRenewalNotificationCheck } from '../enqueues.mts'
import { memberships } from '../queues.mts'

describe('membership operation and Stripe event enqueues', () => {
  it('dispatches renewal notification checks without payload state', async () => {
    const job = await readEnqueuedJob(memberships, await enqueueRenewalNotificationCheck())

    expect(job).toMatchObject({
      name: 'processRenewalNotificationCheck',
      data: {},
      opts: { priority: 100 },
    })
  })

  it('uses a throttled five-minute bucket for Stripe event recovery', async () => {
    await memberships.obliterate({ force: true })
    const timeBucket = 5_666_666
    const dateNow = vi.spyOn(Date, 'now').mockReturnValue(timeBucket * 300_000 + 123)
    try {
      await enqueueRecoverStripeEvents()
      const jobs = await readAllQueueJobs(memberships)
      expect(jobs.find(job => job.id === `stripe-event-recovery__${timeBucket}`)).toMatchObject({
        data: {},
        opts: {
          deduplication: {
            id: 'stripe-event-recovery',
            mode: 'throttle',
            ttl: 300_000,
          },
        },
      })
    } finally {
      dateNow.mockRestore()
      await memberships.obliterate({ force: true })
    }
  })
})
