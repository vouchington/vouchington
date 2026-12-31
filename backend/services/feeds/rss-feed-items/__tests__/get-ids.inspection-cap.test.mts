import { describe, expect, it } from 'vitest'
import { encodeScopedPreciseTimestampCursor } from '@modules/pagination'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followRssFeed,
  followUser,
  hideRssFeedItem,
  insertEntityRelation,
  setRssFeedItemShareSortAtForTest,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import {
  processFollowerDistributionChunk,
  shareRssFeedItemWithFollowers,
} from '@services/follower-distributions'
import { rssFeedItemsWorkConfig } from '@services/rss-feed-items/work-limits'
import { entityRelationsWorkConfig } from '@services/entity-relations/work-limits'
import { updateRssFeedById } from '@services/rss-feeds'
import { hardDeleteTestRssFeedItem } from '@voucha/test-helpers/entities/url-ranking'
import { getRssFeedItemFeedIds } from '../get-ids.mts'
import { resolveRssFeedItemFeedPageOptions } from '../get-ids/page-options.mts'

describe('RSS feed inspected-row continuation', () => {
  it('continues from an empty window through interleaved direct and share deliveries', async ({
    onTestFinished,
  }) => {
    const viewer = await createTestUser()
    const sharer = await createTestUser()
    const followed = await createTestRssFeedWithTiming((await createTestTopic()).id)
    await updateRssFeedById(followed, { discoverable: false })
    await followRssFeed(viewer, followed)
    await followUser(viewer, sharer)

    // The horizon and starting cursor bracket a six-millisecond window in the shared database.
    const dayMs = 24 * 60 * 60 * 1000
    const asOf = new Date()
    const newest = new Date(asOf.getTime() - dayMs + 6)
    const at = (millisecondsAgo: number) => new Date(newest.getTime() - millisecondsAgo)
    const itemIds: string[] = []
    onTestFinished(async () => {
      for (const id of itemIds) await hardDeleteTestRssFeedItem(id)
    })
    // Insert serially so cleanup can run after a partial setup failure.
    const createItem = async (offset: number) => {
      const item = await createTestRssFeedItemWithUrl(followed, { createdAt: at(offset) })
      itemIds.push(item.id)
      return item
    }
    const firstHidden = await createItem(1)
    const secondHidden = await createItem(2)
    const direct = await createItem(4)
    const shared = await createItem(5)
    // Both items enter the sparse follow walk and are rejected after inspection.
    await hideRssFeedItem(viewer, firstHidden)
    await hideRssFeedItem(viewer, secondHidden)
    await processFollowerDistributionChunk(
      (await shareRssFeedItemWithFollowers(sharer, shared.id)).distribution_id,
    )
    await setRssFeedItemShareSortAtForTest({
      recipientUserId: viewer.id,
      rssFeedItemId: shared.id,
      sharedByUserId: sharer.id,
      sortAt: at(3),
    })

    const filters = { feed_type: 'any', limit: 5, time_range: '1d' } as const
    const { cursorScope } = resolveRssFeedItemFeedPageOptions(viewer, filters, asOf)
    const options = {
      ...filters,
      after: encodeScopedPreciseTimestampCursor(
        newest.toISOString().replace('Z', '000Z'),
        direct.id,
        cursorScope,
      ),
    }
    const wholePage = await getRssFeedItemFeedIds(viewer, options, asOf)
    expect(wholePage.results.map(row => [row.entity_id, row.delivery_type])).toEqual([
      [shared.id, 'share'],
      [direct.id, 'direct'],
      [shared.id, 'direct'],
    ])
    await insertEntityRelation('relation__user__read__rss_feed_item', viewer.id, shared.id)
    const restoreUnread = overrideDynamicConfigFieldsForTest(entityRelationsWorkConfig, {
      unread_candidate_limit: 3,
    })
    try {
      const unread = { ...filters, read: false }
      const scope = resolveRssFeedItemFeedPageOptions(viewer, unread, asOf).cursorScope
      const first = await getRssFeedItemFeedIds(
        viewer,
        {
          ...unread,
          after: encodeScopedPreciseTimestampCursor(
            newest.toISOString().replace('Z', '000Z'),
            direct.id,
            scope,
          ),
        },
        asOf,
      )
      expect(first.results).toEqual([])
      expect(first.page_info.has_next_page).toBe(true)
      const older = await getRssFeedItemFeedIds(
        viewer,
        { ...unread, after: first.page_info.end_cursor! },
        asOf,
      )
      expect(older.results.map(row => row.entity_id)).toContain(direct.id)
    } finally {
      restoreUnread()
    }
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

      // With a page size of one, the direct delivery is both the lookahead and the cap row.
      const singleItemPage = await getRssFeedItemFeedIds(
        viewer,
        { ...options, limit: 1, after: first.page_info.end_cursor! },
        asOf,
      )
      expect(singleItemPage.results).toEqual(wholePage.results.slice(0, 1))
      expect(singleItemPage.page_info).toMatchObject({
        has_next_page: true,
        end_cursor: expect.any(String),
      })
      const lookaheadPage = await getRssFeedItemFeedIds(
        viewer,
        { ...options, limit: 1, after: singleItemPage.page_info.end_cursor! },
        asOf,
      )
      expect(lookaheadPage.results).toEqual(wholePage.results.slice(1, 2))

      const unknownHashtag = { ...filters, has_unknown_hashtag: true }
      const { cursorScope: unknownHashtagScope } = resolveRssFeedItemFeedPageOptions(
        viewer,
        unknownHashtag,
        asOf,
      )
      const empty = await getRssFeedItemFeedIds(
        viewer,
        {
          ...unknownHashtag,
          after: encodeScopedPreciseTimestampCursor(
            newest.toISOString().replace('Z', '000Z'),
            direct.id,
            unknownHashtagScope,
          ),
        },
        asOf,
      )
      expect(empty).toEqual({
        results: [],
        page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      })
    } finally {
      restore()
    }
  })
})
