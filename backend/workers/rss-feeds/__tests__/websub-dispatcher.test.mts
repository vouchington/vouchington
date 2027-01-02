import { describe, expect, it, onTestFinished } from 'vitest'
import { RSS_FEEDS_WEBSUB_REQUEST_JOB } from '@queues/background/enqueues/rss-feeds-jobs'
import { background } from '@queues/background/queues'
import { rssFeedWebsubConfig } from '@services/rss-feeds/websub/config'
import { readAllQueueJobs } from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  createTestWebsubSubscription,
  makeTestWebsubSubscriptionDue,
} from '@voucha/test-helpers/rss-feed-websub'
import { processWebsubDispatcher } from '../processors.mts'

// Older than any row another test leaves due, so these rows come first in the sweep.
const OLDEST = new Date('2001-01-01T00:00:00.000Z')
const SECOND_OLDEST = new Date('2001-01-02T00:00:00.000Z')

async function requestJobs(ids: string[]) {
  return (await readAllQueueJobs(background)).filter(
    job =>
      job.name === RSS_FEEDS_WEBSUB_REQUEST_JOB.name &&
      ids.includes((job.data as { subscriptionId: string }).subscriptionId),
  )
}

describe('processWebsubDispatcher', () => {
  it('queues no more than one batch, longest overdue first', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, {
        is_enabled: true,
        sweep_batch_size: 1,
      }),
    )
    const first = await createTestWebsubSubscription()
    onTestFinished(() => makeTestWebsubSubscriptionDue(first.id, new Date()))
    const second = await createTestWebsubSubscription()
    onTestFinished(() => makeTestWebsubSubscriptionDue(second.id, new Date()))
    onTestFinished(async () => {
      const jobs = await requestJobs([first.id, second.id])
      await Promise.all(jobs.map(job => job.remove()))
    })
    await makeTestWebsubSubscriptionDue(first.id, OLDEST)
    await makeTestWebsubSubscriptionDue(second.id, SECOND_OLDEST)

    expect(await processWebsubDispatcher()).toEqual({ count: 1 })

    const jobs = await requestJobs([first.id, second.id])
    expect(jobs.map(job => job.data)).toEqual([{ subscriptionId: first.id }])
  })

  it('queues nothing while the feature is off', async () => {
    onTestFinished(overrideDynamicConfigFieldsForTest(rssFeedWebsubConfig, { is_enabled: false }))
    const { id } = await createTestWebsubSubscription()
    expect(await processWebsubDispatcher()).toEqual({ count: 0 })
    expect(await requestJobs([id])).toHaveLength(0)
  })
})
