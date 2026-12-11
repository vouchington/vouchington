import { describe, expect, it } from 'vitest'
import { seedExperienceSeriesCleanup } from '@voucha/test-helpers/experience-series-cleanup'
import { withCommittedPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { cleanupExperienceSeriesPage } from './cleanup-experience-series.mts'

describe('empty experience series cleanup', () => {
  it('bounds inspected rows even when the first series still has a member', async () => {
    await using fixture = await seedExperienceSeriesCleanup()
    const { query, from, live, empty, end } = fixture
    const page = { query, batchSize: 1, sweepEnd: end }
    const first = await cleanupExperienceSeriesPage({ ...page, afterId: from })
    expect(first).toEqual({ scanned: 1, deleted: 0, last_id: live })
    const second = await cleanupExperienceSeriesPage({ ...page, afterId: first.last_id })
    expect(second).toEqual({ scanned: 1, deleted: 1, last_id: empty })

    await fixture.deleteMember()
    expect(await cleanupExperienceSeriesPage({ ...page, afterId: from })).toEqual({
      scanned: 1,
      deleted: 1,
      last_id: live,
    })
  })

  it('drains follows and subscriptions in bounded batches before retiring the series', async () => {
    await using fixture = await seedExperienceSeriesCleanup()
    const { query, live, empty, end } = fixture
    await fixture.addInterests()

    const page = { query, batchSize: 1, afterId: live, sweepEnd: end }
    expect(await cleanupExperienceSeriesPage(page)).toEqual({
      scanned: 1,
      deleted: 0,
      last_id: empty,
    })
    expect(await cleanupExperienceSeriesPage(page)).toEqual({
      scanned: 1,
      deleted: 1,
      last_id: empty,
    })
  })

  it('preserves follows and subscriptions during a concurrent follow-up', async () => {
    await using fixture = await seedExperienceSeriesCleanup()
    const { query, from, live, empty } = fixture
    await fixture.addInterests(live)
    await query.commit()

    await withCommittedPostgresTransactionForTest(async append => {
      await fixture.attachFollowUp(append)
      await withCommittedPostgresTransactionForTest(fixture.deleteMember)

      await withCommittedPostgresTransactionForTest(async cleanup => {
        const page = { query: cleanup, batchSize: 1, afterId: from, sweepEnd: empty }
        expect(await cleanupExperienceSeriesPage(page)).toEqual({
          scanned: 1,
          deleted: 0,
          last_id: live,
        })
      })
    })

    expect(await fixture.countLiveInterests()).toEqual({ follows: 2, subscriptions: 2 })
  })
})
