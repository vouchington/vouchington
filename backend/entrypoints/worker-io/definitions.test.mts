import { describe, expect, it } from 'vitest'
import { upsertSchedules as upsertBloomFilterSchedules } from '@queues/bloom-filters/enqueues/schedules'
import { upsertSchedules as upsertMembershipSchedules } from '@queues/memberships/enqueues/schedules'
import { upsertSchedules as upsertPsqlSchedules } from '@queues/psql/enqueues/schedules'
import { upsertSchedules as upsertEmailSchedules } from '@queues/emails/enqueues/schedules'
import { upsertSchedules as upsertCrawlEmbedsSchedules } from '@queues/crawl-embeds/enqueues/schedules'
import { upsertSchedules as upsertHackerNewsFlagSchedules } from '@queues/hacker-news-flags/enqueues/schedules'
import { scheduledJobManifest as evalRetentionManifest } from '@queues/eval-retention/enqueues/schedules'
import { evalRetentionQueue } from '@queues/eval-retention/queues'
import { SCHEDULE_DEFINITIONS } from './definitions.mts'

describe('worker-io SCHEDULE_DEFINITIONS load functions', () => {
  it('each schedule definition load resolves to the expected export', async () => {
    const byQueue = (name: string) => SCHEDULE_DEFINITIONS.find(d => d.queueName === name)!

    await expect(byQueue('emails').load()).resolves.toBe(upsertEmailSchedules)
    await expect(byQueue('crawl_embeds').load()).resolves.toBe(upsertCrawlEmbedsSchedules)
    await expect(byQueue('psql').load()).resolves.toBe(upsertPsqlSchedules)
    await expect(byQueue('bloom-filters').load()).resolves.toBe(upsertBloomFilterSchedules)
    await expect(byQueue('hacker-news-flags').load()).resolves.toBe(upsertHackerNewsFlagSchedules)
    await expect(byQueue('memberships').load()).resolves.toBe(upsertMembershipSchedules)
    await expect(byQueue('background').load()).resolves.toBeTypeOf('function')
  })

  it('registers the background (including account recovery) and Stripe recovery schedules', async () => {
    const upsertBackgroundSchedules = await SCHEDULE_DEFINITIONS.find(
      d => d.queueName === 'background',
    )!.load()
    await expect(
      Promise.all([upsertBackgroundSchedules(), upsertMembershipSchedules()]),
    ).resolves.toHaveLength(2)
  })
  it('registers eval retirement and exposes the operator trigger', async () => {
    const upsert = await SCHEDULE_DEFINITIONS.find(d => d.queueName === 'eval-retention')!.load()
    await upsert()
    const schedule = evalRetentionManifest.jobs[0]!
    expect(await evalRetentionQueue.getJobScheduler(schedule.schedulerId)).toMatchObject({
      template: { name: 'retireEvalRuns' },
    })
    const surface = schedule.operatorSurfaces[0]!
    if (surface.kind !== 'scheduled-jobs') throw new Error('Missing eval retirement trigger')
    const triggered = (await surface.trigger()) as { id: string; name: string }
    expect(triggered.name).toBe('retireEvalRuns')
    await (await evalRetentionQueue.getJob(triggered.id))!.remove()
  })
})
