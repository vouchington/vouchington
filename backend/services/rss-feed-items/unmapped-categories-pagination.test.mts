import { describe, it, expect, beforeAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import {
  createTestUser,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
  insertUnmappedRssFeedItemCategory,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import {
  getUnmappedRssFeedItemCategories,
  rejectRssFeedItemCategory,
} from './unmapped-categories.mts'

describe('getUnmappedRssFeedItemCategories pending pagination', () => {
  const r = () => randomUUID().slice(0, 8)

  let adminUser: PrivateUser

  beforeAll(async () => {
    adminUser = await createTestUser({ administrator: true })
  })

  it('paginates tied pending categories by category_text ASC across tie and rank boundaries while excluding rejections', async () => {
    const suffix = r()
    const topic = await createTestTopic({ user: adminUser })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const items = await Promise.all(
      Array.from({ length: 6 }, () => createTestRssFeedItemWithUrl(feedId)),
    )
    const catA = `tie-pending-a-${suffix}`
    const catB = `tie-pending-b-${suffix}`
    const catC = `tie-pending-c-${suffix}`
    const catRejected = `tie-pending-ab-rejected-${suffix}`
    const catLower = `tie-pending-lower-${suffix}`

    await Promise.all([
      ...items.flatMap(item => [
        insertUnmappedRssFeedItemCategory(item.id, catA),
        insertUnmappedRssFeedItemCategory(item.id, catB),
        insertUnmappedRssFeedItemCategory(item.id, catC),
        insertUnmappedRssFeedItemCategory(item.id, catRejected),
      ]),
      ...items.slice(0, 5).map(item => insertUnmappedRssFeedItemCategory(item.id, catLower)),
    ])
    await rejectRssFeedItemCategory(adminUser, catRejected)

    const owned = new Set([catA, catB, catC, catRejected, catLower])
    const seen: Array<{ category_text: string; item_count: number; rejected: boolean }> = []
    let after: string | undefined

    for (let pageIndex = 0; pageIndex < 50; pageIndex += 1) {
      const page = await getUnmappedRssFeedItemCategories({
        status: 'pending',
        limit: 2,
        after,
      })
      for (const row of page.results) {
        if (owned.has(row.category_text)) seen.push(row)
      }
      if (seen.length >= 4 || !page.page_info.has_next_page || !page.page_info.end_cursor) break
      after = page.page_info.end_cursor
    }

    expect(seen).toEqual([
      { category_text: catA, item_count: 6, rejected: false },
      { category_text: catB, item_count: 6, rejected: false },
      { category_text: catC, item_count: 6, rejected: false },
      { category_text: catLower, item_count: 5, rejected: false },
    ])
  })
})
