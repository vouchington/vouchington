import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser, getLatestTestRssFeedStateChange } from '@voucha/test-helpers'
import { createTestRssFeed } from '@voucha/test-helpers/rss-feed-create'
import { createCompletedTestAdminImportWithFeed } from '../../test-helpers/rss-hard-delete-import-fixtures.mts'
import {
  countTestFeedRows,
  countTestHardDeleteFeedCrawls,
  deleteTestRssFeedRow,
  insertTestFeedCrawl,
  readTestFirstFeedSettingChange,
} from '../../test-helpers/rss-hard-delete-queries.mts'
import {
  insertLateTestFeedSetting,
  overlapTestFeedDeletion,
  repointTestFeedCrawl,
} from '../../test-helpers/rss-hard-delete-race.mts'
import { hardDeleteRssFeedChildPage } from './hard-delete-child-page.mts'
import { finalizeHardDeleteRssFeed } from './hard-delete-finalize.mts'

async function testFeedId() {
  const { id } = await createTestRssFeed({})
  onTestFinished(() => deleteTestRssFeedRow(id))
  return id
}

async function expectDeleted(id: string) {
  expect(await finalizeHardDeleteRssFeed(id)).toEqual({ deleted: true, remaining: null })
  expect(await countTestFeedRows(id)).toBe(0)
  expect(await countTestHardDeleteFeedCrawls(id)).toBe(0)
  expect(await readTestFirstFeedSettingChange(id)).toBeNull()
}

async function expectCrawlDrained(id: string) {
  expect(await countTestHardDeleteFeedCrawls(id)).toBe(1)
  await hardDeleteRssFeedChildPage(id, 'setting_changes')
  expect(await finalizeHardDeleteRssFeed(id)).toEqual({ deleted: false, remaining: 'crawls' })
  await hardDeleteRssFeedChildPage(id, 'crawls')
  await expectDeleted(id)
}

describe('RSS feed writes during hard deletion', () => {
  it('drains a crawl inserted across acceptance', async () => {
    const id = await testFeedId()
    await overlapTestFeedDeletion(id, 'insertTestFeedCrawl', () => insertTestFeedCrawl(id))
    await expect(insertTestFeedCrawl(id)).rejects.toMatchObject({ code: '23514' })
    await expectCrawlDrained(id)
  })

  it('drains a crawl repointed across acceptance', async () => {
    const source = await testFeedId()
    const id = await testFeedId()
    await insertTestFeedCrawl(source)
    await overlapTestFeedDeletion(id, 'repointTestFeedCrawl', () =>
      repointTestFeedCrawl(source, id),
    )
    expect(await countTestHardDeleteFeedCrawls(source)).toBe(0)
    await expectCrawlDrained(id)
  })

  it('drains a setting committed after acceptance and rejects a subsequent setting', async () => {
    const id = await testFeedId()
    await overlapTestFeedDeletion(id, 'insertLateTestFeedSetting', () =>
      insertLateTestFeedSetting(id),
    )
    expect(await getLatestTestRssFeedStateChange('discoverability', id)).toMatchObject({
      reason: 'Late setting',
    })
    await expect(insertLateTestFeedSetting(id)).rejects.toMatchObject({ code: '23514' })
    expect(await finalizeHardDeleteRssFeed(id)).toEqual({
      deleted: false,
      remaining: 'setting_changes',
    })
    await hardDeleteRssFeedChildPage(id, 'setting_changes')
    await expectDeleted(id)
  })

  it('rejects an overlapping retained admin link and finishes deletion', async () => {
    const id = await testFeedId()
    const user = await createTestUser({ administrator: true })
    await expect(
      overlapTestFeedDeletion(id, 'insertTestAdminImportFeedRow', () =>
        createCompletedTestAdminImportWithFeed(user.id, id),
      ),
    ).rejects.toMatchObject({ code: '23514' })
    await hardDeleteRssFeedChildPage(id, 'setting_changes')
    await expectDeleted(id)
  })
})
