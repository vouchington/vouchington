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
    // The read has no upper bound, so rows other tests leave after this window still count. Compare
    // against the counts before this test's post instead of assuming nothing sits after the window.
    const window = await acquireTestFutureDateWindow({ unboundedRead: true })
    onTestFinished(() => window.release())
    const now = new Date(window.start.getTime() + 31 * 86_400_000 + 6 * 3_600_000)
    const postedAt = new Date(now.getTime() - 20 * 3_600_000)
    const read = () =>
      countGrowthDauMau(
        new Date(now.getTime() - 86_400_000),
        new Date(now.getTime() - 30 * 86_400_000),
        now,
      )
    const before = await read()
    const postId = await insertTestPost({
      id: getMinUuidv7ForDate(postedAt),
      title: 'Yesterday author without rollup',
      slug: `dau-mau-${crypto.randomUUID()}`,
      markdown: 'Raw post inside the DAU window, absent from the rollup.',
      createdById: author.id,
      createdAt: postedAt,
    })
    try {
      const after = await read()
      expect({ dau: after.dau - before.dau, mau: after.mau - before.mau }).toEqual({
        dau: 1,
        mau: 1,
      })
    } finally {
      await hardDeleteTestPost(postId)
    }
  })
})
