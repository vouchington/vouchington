import { describe, it, expect, beforeAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { encodeCursor } from '@modules/pagination'
import {
  createTestUser,
  createTestTopic,
  createTestRssFeedWithTiming,
  createTestRssFeedItemWithUrl,
  insertUnmappedRssFeedItemCategory,
  deleteUnmappedRssFeedItemCategory,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import {
  getUnmappedRssFeedItemCategories,
  rejectRssFeedItemCategory,
  unrejectRssFeedItemCategory,
  type UnmappedCategoryStatus,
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

    // Seed counts strictly above whatever already exists in the shared test database so our
    // fixtures sit at the head of the pending queue without needing an arbitrary page cap.
    const head = await getUnmappedRssFeedItemCategories({ status: 'pending', limit: 1 })
    const highCount = Math.max((head.results[0]?.item_count ?? 0) + 2, 6)
    const lowerCount = highCount - 1

    const items = await Promise.all(
      Array.from({ length: highCount }, () => createTestRssFeedItemWithUrl(feedId)),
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
      ...items
        .slice(0, lowerCount)
        .map(item => insertUnmappedRssFeedItemCategory(item.id, catLower)),
    ])
    await rejectRssFeedItemCategory(adminUser, catRejected)

    const owned = new Set([catA, catB, catC, catRejected, catLower])
    const seen: Array<{ category_text: string; item_count: number; rejected: boolean }> = []
    let after: string | undefined
    let pagesVisited = 0

    for (;;) {
      const page = await getUnmappedRssFeedItemCategories({
        status: 'pending',
        limit: 2,
        after,
      })
      pagesVisited += 1
      for (const row of page.results) {
        if (owned.has(row.category_text)) seen.push(row)
      }
      const reachedBelowLowerCount =
        page.results.length > 0 && page.results.every(row => row.item_count < lowerCount)
      if (!page.page_info.has_next_page || !page.page_info.end_cursor || reachedBelowLowerCount) {
        break
      }
      after = page.page_info.end_cursor
    }

    expect(pagesVisited).toBeGreaterThanOrEqual(2)
    expect(seen).toEqual([
      { category_text: catA, item_count: highCount, rejected: false },
      { category_text: catB, item_count: highCount, rejected: false },
      { category_text: catC, item_count: highCount, rejected: false },
      { category_text: catLower, item_count: lowerCount, rejected: false },
    ])
  })

  it('retains a rejection across the first and last unmapped item until staff restores it', async () => {
    const prefix = `rejection-count-lifecycle-${r()}`
    const categoryText = `${prefix}-category`
    const topic = await createTestTopic({ user: adminUser })
    const feedId = await createTestRssFeedWithTiming(topic.id)
    const item = await createTestRssFeedItemWithUrl(feedId)
    const readPage = (status: UnmappedCategoryStatus, score: number) =>
      getUnmappedRssFeedItemCategories({
        status,
        limit: 1,
        after: encodeCursor({ score, id: prefix }),
      })

    await rejectRssFeedItemCategory(adminUser, categoryText)
    expect((await readPage('rejected', 0)).results).toEqual([
      { category_text: categoryText, item_count: 0, rejected: true },
    ])
    await insertUnmappedRssFeedItemCategory(item.id, categoryText)
    expect((await readPage('rejected', 1)).results).toEqual([
      { category_text: categoryText, item_count: 1, rejected: true },
    ])
    expect((await readPage('pending', 1)).results.map(row => row.category_text)).not.toContain(
      categoryText,
    )

    await deleteUnmappedRssFeedItemCategory(item.id, categoryText)
    expect((await readPage('all', 0)).results).toEqual([
      { category_text: categoryText, item_count: 0, rejected: true },
    ])
    await unrejectRssFeedItemCategory(adminUser, categoryText)
    expect((await readPage('all', 0)).results.map(row => row.category_text)).not.toContain(
      categoryText,
    )
    await insertUnmappedRssFeedItemCategory(item.id, categoryText)
    expect((await readPage('pending', 1)).results).toEqual([
      { category_text: categoryText, item_count: 1, rejected: false },
    ])
  })
})
