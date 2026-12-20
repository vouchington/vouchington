import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { scheduledJobManifest as flagsManifest } from '@queues/hacker-news-flags/enqueues/schedules'
import { background } from '@queues/background/queues'
import { upsertSchedules as upsertBloomFilterSchedules } from '@queues/bloom-filters/enqueues/schedules'
import { upsertSchedules as upsertMembershipSchedules } from '@queues/memberships/enqueues/schedules'
import { memberships } from '@queues/memberships/queues'
import { upsertSchedules as upsertPsqlSchedules } from '@queues/psql/enqueues/schedules'
import { upsertSchedules as upsertEmailSchedules } from '@queues/emails/enqueues/schedules'
import { upsertSchedules as upsertCrawlEmbedsSchedules } from '@queues/crawl-embeds/enqueues/schedules'
import { scheduledJobManifest as evalRetentionManifest } from '@queues/background/enqueues/evals-schedules'
import { scheduledJobManifest as banReconciliationManifest } from '@queues/community-ban-reconciliation/enqueues/schedules'
import { readEnqueuedJob } from '@voucha/test-helpers'
import { SCHEDULE_DEFINITIONS } from './definitions.mts'

describe('worker-io SCHEDULE_DEFINITIONS load functions', () => {
  it('each schedule definition load resolves to the expected export', async () => {
    const byQueue = (name: string) => SCHEDULE_DEFINITIONS.find(d => d.queueName === name)!

    await expect(byQueue('emails').load()).resolves.toBe(upsertEmailSchedules)
    await expect(byQueue('crawl_embeds').load()).resolves.toBe(upsertCrawlEmbedsSchedules)
    await expect(byQueue('psql').load()).resolves.toBe(upsertPsqlSchedules)
    await expect(byQueue('bloom-filters').load()).resolves.toBe(upsertBloomFilterSchedules)
    await expect(byQueue('memberships').load()).resolves.toBe(upsertMembershipSchedules)
    await expect(byQueue('background').load()).resolves.toBeTypeOf('function')
  })

  it('registers the background (including account recovery) and Stripe recovery schedules', async () => {
    // Record registrations without starting recurring work in the shared test queues.
    using backgroundUpsert = vi.spyOn(background, 'upsertJobScheduler').mockResolvedValue(undefined)
    using membershipsUpsert = vi
      .spyOn(memberships, 'upsertJobScheduler')
      .mockResolvedValue(undefined)
    const upsertBackgroundSchedules = await SCHEDULE_DEFINITIONS.find(
      d => d.queueName === 'background',
    )!.load()
    await Promise.all([upsertBackgroundSchedules(), upsertMembershipSchedules()])
    expect(backgroundUpsert.mock.calls.map(([id]) => id)).toEqual(
      expect.arrayContaining([
        'accountDataRequestRecovery',
        'repairHackerNewsFlags',
        'readmitHackerNewsLookups',
      ]),
    )
    expect(membershipsUpsert.mock.calls.map(([id]) => id)).toContain('stripeEventRecovery')
  })
  it('registers eval retirement and exposes the operator trigger', async () => {
    using upsert = vi.spyOn(background, 'upsertJobScheduler').mockResolvedValue(undefined)
    await (
      await SCHEDULE_DEFINITIONS.find(d => d.queueName === 'background')!.load()
    )()
    const schedule = evalRetentionManifest.jobs.find(
      job => job.schedulerId === 'evals-retire-runs',
    )!
    const expected = {
      name: 'evals.retireEvalRuns',
      data: {},
      opts: { priority: 100, attempts: 1, ordering: { key: 'evals:retention', concurrency: 1 } },
    }
    expect(upsert.mock.calls.find(([id]) => id === schedule.schedulerId)?.[2]).toMatchObject(
      expected,
    )
    const surface = schedule.operatorSurfaces[0]!
    if (surface.kind !== 'scheduled-jobs') throw new Error('Missing eval retirement trigger')
    const job = await readEnqueuedJob(background, await surface.trigger())
    onTestFinished(() => job.remove())
    expect(job).toMatchObject(expected)
  })

  it.each([
    ['repairHackerNewsFlags', 'repair'],
    ['readmitHackerNewsLookups', 'readmission'],
  ])('routes manual %s through its background recovery lane', async (id, kind) => {
    const surface = flagsManifest.jobs.find(job => job.schedulerId === id)?.operatorSurfaces[0]
    if (surface?.kind !== 'scheduled-jobs') throw new Error(`Missing operator trigger for ${id}`)
    const job = await readEnqueuedJob(background, await surface.trigger())
    onTestFinished(() => job.remove())
    expect(job).toMatchObject({
      name: `hacker-news-flags.${id}`,
      data: { kind },
      opts: { priority: 100, ordering: { key: `hacker-news-flags:${kind}`, concurrency: 1 } },
    })
  })

  it('registers community ban recovery and enqueues an operator sweep', async () => {
    const schedule = banReconciliationManifest.jobs[0]!
    using upsert = vi.spyOn(background, 'upsertJobScheduler').mockResolvedValue(undefined)
    await (
      await SCHEDULE_DEFINITIONS.find(d => d.queueName === 'background')!.load()
    )()
    expect(upsert.mock.calls.find(([id]) => id === schedule.schedulerId)?.[2]).toMatchObject({
      name: 'community-ban-reconciliation.sweepCommunityBans',
      data: {},
      opts: { ordering: { key: 'community-ban-reconciliation', concurrency: 1 } },
    })
    const surface = schedule.operatorSurfaces[0]!

    if (surface.kind !== 'scheduled-jobs') throw new Error('Missing community ban recovery trigger')
    const job = await readEnqueuedJob(background, await surface.trigger())
    onTestFinished(() => job.remove())
    expect(job).toMatchObject({ name: 'community-ban-reconciliation.sweepCommunityBans', data: {} })
  })
})
