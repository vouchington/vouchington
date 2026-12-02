import { describe, expect, it, onTestFinished } from 'vitest'
import {
  acquireTestFutureDateWindow,
  createTestUser,
  hardDeleteTestPost,
  insertTestPost,
} from '@voucha/test-helpers'
import { getMinUuidv7ForDate } from '@modules/utils'
import { countGrowthDauMau } from './read-growth.mts'

describe('countGrowthDauMau', () => {
  it('counts a DAU author in MAU when yesterday has no rollup row for them', async () => {
    const author = await createTestUser()
    const futureAuthor = await createTestUser()
    const window = await acquireTestFutureDateWindow()
    onTestFinished(() => window.release())
    const now = new Date(window.start.getTime() + 31 * 86_400_000 + 6 * 3_600_000)
    const postedAt = new Date(now.getTime() - 20 * 3_600_000)
    const afterNow = new Date(now.getTime() + 60_000)
    const ids: string[] = []
    try {
      ids.push(
        await insertTestPost({
          id: getMinUuidv7ForDate(postedAt),
          title: 'Yesterday author without rollup',
          slug: `dau-mau-${crypto.randomUUID()}`,
          markdown: 'Raw post inside the DAU window, absent from the rollup.',
          createdById: author.id,
          createdAt: postedAt,
        }),
      )
      ids.push(
        await insertTestPost({
          id: getMinUuidv7ForDate(afterNow),
          title: 'Post after now inside the same window',
          slug: `dau-mau-after-${crypto.randomUUID()}`,
          markdown: 'Must not be counted past the upper bound.',
          createdById: futureAuthor.id,
          createdAt: afterNow,
        }),
      )
      const counts = await countGrowthDauMau(
        new Date(now.getTime() - 86_400_000),
        new Date(now.getTime() - 30 * 86_400_000),
        now,
      )
      expect(counts).toEqual({ dau: 1, mau: 1 })
    } finally {
      for (const id of ids) await hardDeleteTestPost(id)
    }
  })
})
