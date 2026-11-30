import { describe, expect, it } from 'vitest'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followRssFeed,
  followUser,
  setRssFeedItemShareSortAtForTest,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  processFollowerDistributionChunk,
  shareRssFeedItemWithFollowers,
} from '@services/follower-distributions'
import { rssFeedItemsWorkConfig } from '@services/rss-feed-items/work-limits'
import { getRssFeedItemFeedIds } from '../get-ids.mts'

describe('RSS feed inspected-row continuation', () => {
  it('continues from an empty window through interleaved direct and share deliveries', async () => {
    const viewer = await createTestUser()
    const sharer = await createTestUser()
    const followed = await createTestRssFeedWithTiming((await createTestTopic()).id)
    const unfollowed = await createTestRssFeedWithTiming((await createTestTopic()).id)
    await followRssFeed(viewer, followed)
    await followUser(viewer, sharer)

    // Isolate the capped walk from other tests' deliveries in the shared database.
    const asOf = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
    const at = (secondsAgo: number) => new Date(asOf.getTime() - secondsAgo * 1000)
    const [, , direct, shared] = await Promise.all([
      createTestRssFeedItemWithUrl(unfollowed, { createdAt: at(1) }),
      createTestRssFeedItemWithUrl(unfollowed, { createdAt: at(2) }),
      createTestRssFeedItemWithUrl(followed, { createdAt: at(4) }),
      createTestRssFeedItemWithUrl(followed, { createdAt: at(5) }),
    ])
    await processFollowerDistributionChunk(
      (await shareRssFeedItemWithFollowers(sharer, shared.id)).distribution_id,
    )
    await setRssFeedItemShareSortAtForTest({
      recipientUserId: viewer.id,
      rssFeedItemId: shared.id,
      sharedByUserId: sharer.id,
      sortAt: at(3),
    })

    const options = { feed_type: 'any', limit: 5, time_range: '1d' } as const
    const wholePage = await getRssFeedItemFeedIds(viewer, options, asOf)
    expect(wholePage.results.map(row => [row.entity_id, row.delivery_type])).toEqual([
      [shared.id, 'share'],
      [direct.id, 'direct'],
      [shared.id, 'direct'],
    ])
    const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      feed_inspected_row_cap: 2,
    })
    try {
      const first = await getRssFeedItemFeedIds(viewer, options, asOf)
      expect(first.results).toEqual([])
      expect(first.page_info).toEqual({
        has_next_page: true,
        start_cursor: null,
        end_cursor: expect.any(String),
      })
      const secondPage = await getRssFeedItemFeedIds(
        viewer,
        { ...options, after: first.page_info.end_cursor! },
        asOf,
      )
      expect(secondPage.results).toEqual(wholePage.results.slice(0, 2))
      expect(secondPage.page_info.has_next_page).toBe(true)
      const last = await getRssFeedItemFeedIds(
        viewer,
        { ...options, after: secondPage.page_info.end_cursor! },
        asOf,
      )
      expect(last.results).toEqual(wholePage.results.slice(2))
      expect(last.page_info).toMatchObject({ has_next_page: false, end_cursor: null })
      expect(first.page_info.end_cursor).not.toBe(secondPage.page_info.end_cursor)
    } finally {
      restore()
    }
  })
})
