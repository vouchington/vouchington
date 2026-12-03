import { describe, expect, it, onTestFinished } from 'vitest'
import {
  acquireTestFutureDateWindow,
  createTestUser,
  hardDeleteTestPost,
  insertTestPost,
} from '@voucha/test-helpers'
import {
  readTestGrowthAuthor,
  readTestGrowthTotalId,
  readTestReportingSourceDayEvents,
  recomputeTestGrowthDay,
} from '@voucha/test-helpers/reporting-daily-rollups'
import { readGrowthRequestFacts } from './read-growth.mts'

describe('reporting daily recomputation', () => {
  it('replaces completed-day author membership and retains a recoverable day after physical source deletion', async () => {
    const author = await createTestUser()
    const date = new Date(Date.now() - 2 * 86_400_000)
    date.setUTCHours(12, 0, 0, 0)
    const day = date.toISOString().slice(0, 10)
    const id = await insertTestPost({
      title: 'Reporting source loss',
      slug: `reporting-source-${crypto.randomUUID()}`,
      markdown: 'A completed-day contribution.',
      createdById: author.id,
      createdAt: date,
    })
    await recomputeTestGrowthDay(day)
    const totalId = await readTestGrowthTotalId(day)
    expect(totalId).toBeTypeOf('string')
    expect(await readTestGrowthAuthor(day, author.id)).toBe(true)
    const before = await readTestReportingSourceDayEvents(day, 'post_deletion')
    await hardDeleteTestPost(id)
    expect(await readTestReportingSourceDayEvents(day, 'post_deletion')).toBeGreaterThan(before)
    await recomputeTestGrowthDay(day)
    expect(await readTestGrowthAuthor(day, author.id)).toBe(false)
    expect(await readTestGrowthTotalId(day)).toBe(totalId)
  })

  it('preserves the strict UUID lower boundary even when the range begins at midnight', async () => {
    const { getMinUuidv7ForDate, getMaxUuidv7ForDate } = await import('@modules/utils')
    const { getContentProduction } = await import('../growth-metrics/get-content-production.mts')
    const lowerAuthor = await createTestUser()
    const upperAuthor = await createTestUser()
    const futureAuthor = await createTestUser()
    const window = await acquireTestFutureDateWindow()
    onTestFinished(() => window.release())
    const date = new Date(window.start.getTime() + 86_400_000)
    const now = new Date(date.getTime() + 12 * 3_600_000)
    const afterNow = new Date(now.getTime() + 60_000)
    const readContent = async () =>
      getContentProduction('all', date, await readGrowthRequestFacts(date, now))
    const before = await readContent()
    expect(before.total_posts).toBe(0)
    const ids: string[] = []
    try {
      for (const [id, author] of [
        [getMinUuidv7ForDate(date), lowerAuthor],
        [getMaxUuidv7ForDate(date), upperAuthor],
        [getMinUuidv7ForDate(afterNow), futureAuthor],
      ] as const) {
        ids.push(
          await insertTestPost({
            id,
            title: 'Exact reporting boundary',
            slug: `reporting-boundary-${crypto.randomUUID()}`,
            markdown: 'Synthetic UUID boundary.',
            createdById: author.id,
          }),
        )
      }
      const after = await readContent()
      expect(after.total_posts).toBe(1)
    } finally {
      for (const id of ids) await hardDeleteTestPost(id)
    }
  })

  it('records a newly inserted historical follow day after that day could already have been materialized', async () => {
    const { insertTestHistoricalReportingFollow } =
      await import('@voucha/test-helpers/reporting-daily-rollups')
    const subject = await createTestUser()
    const object = await createTestUser()
    const createdAt = new Date(Date.now() - 20 * 86_400_000)
    const day = createdAt.toISOString().slice(0, 10)
    const before = await readTestReportingSourceDayEvents(day, 'user_follow')
    await insertTestHistoricalReportingFollow(subject.id, object.id, createdAt)
    expect(await readTestReportingSourceDayEvents(day, 'user_follow')).toBeGreaterThan(before)
  })
})
