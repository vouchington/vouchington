import { describe, expect, it } from 'vitest'
import { createTestUser, insertTestCrawler, insertTestUrlHostname } from '@voucha/test-helpers'
import {
  countCapturedQueriesByAnnotation,
  withCapturedTestQueries,
} from '@voucha/test-helpers/query-capture'
import { INVALID_INPUT } from '@modules/on-error/error-codes'
import { getCrawlerById } from './get.mts'
import { updateCrawlerForUser } from './update-for-user.mts'

describe('updateCrawlerForUser', () => {
  async function createPriorityFixture() {
    const admin = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `crawler-priority-${crypto.randomUUID()}.example.com`,
    })
    const crawlerId = await insertTestCrawler({ hostnameId, description: 'Priority', priority: 7 })
    return { admin, crawlerId }
  }

  it.each([-2_147_483_648, 2_147_483_647])('saves priority %i', async priority => {
    const { admin, crawlerId } = await createPriorityFixture()

    const updated = await updateCrawlerForUser(admin, crawlerId, { priority })

    expect(updated.priority).toBe(priority)
    await expect(getCrawlerById(crawlerId)).resolves.toMatchObject({ priority })
  })

  it.each([-2_147_483_649, 2_147_483_648, 1.5])(
    'rejects priority %s without changing the stored value',
    async priority => {
      const { admin, crawlerId } = await createPriorityFixture()

      await expect(updateCrawlerForUser(admin, crawlerId, { priority })).rejects.toMatchObject({
        status: 422,
        code: INVALID_INPUT,
      })
      await expect(getCrawlerById(crawlerId)).resolves.toMatchObject({ priority: 7 })
    },
  )

  it('reads the crawler once for an update and a no-op', async () => {
    const admin = await createTestUser({ administrator: true })
    const hostnameId = await insertTestUrlHostname({
      hostname: `crawler-update-query-${crypto.randomUUID()}.example.com`,
    })
    const crawlerId = await insertTestCrawler({ hostnameId, description: 'Before' })

    const changed = await withCapturedTestQueries(() =>
      updateCrawlerForUser(admin, crawlerId, { description: 'After' }),
    )
    expect(changed.result.description).toBe('After')
    expect(countCapturedQueriesByAnnotation(changed.queries, 'getCrawlerById')).toBe(1)

    const unchanged = await withCapturedTestQueries(() =>
      updateCrawlerForUser(admin, crawlerId, {}),
    )
    expect(unchanged.result.description).toBe('After')
    expect(countCapturedQueriesByAnnotation(unchanged.queries, 'getCrawlerById')).toBe(1)
  })

  it('preserves ID and existence errors before update-field validation', async () => {
    const admin = await createTestUser({ administrator: true })
    const invalidUpdates = { hostname_id: 'not-a-hostname-id' }

    await expect(
      updateCrawlerForUser(admin, 'not-a-crawler-id', invalidUpdates),
    ).rejects.toMatchObject({
      status: 422,
      message: 'Invalid crawler ID: not-a-crawler-id',
    })
    await expect(updateCrawlerForUser(admin, '', invalidUpdates)).rejects.toMatchObject({
      status: 422,
      message: 'Invalid crawler ID: ',
    })
    await expect(
      updateCrawlerForUser(admin, '00000000-0000-0000-0000-000000000000', invalidUpdates),
    ).rejects.toMatchObject({ status: 404, message: 'Crawler not found' })
  })
})
