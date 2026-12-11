import { describe, expect, it } from 'vitest'
import { updateRssFeedById } from '@services/rss-feeds'
import { rssFeedItemsWorkConfig } from '@services/rss-feed-items/work-limits'
import type { PageInfo } from '@voucha/types/pagination'
import {
  createTestRssFeedItemWithUrl,
  createTestRssFeedWithTiming,
  createTestTopic,
  createTestUser,
  followRssFeed,
  hideRssFeedItem,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { hardDeleteTestRssFeedItem } from '@voucha/test-helpers/entities/url-ranking'
import { callStructuredMcpTool, optionArgs } from '@voucha/test-helpers/mcp-tool-contract'

describe('REST and MCP RSS inspected-page contract', () => {
  it('continues from an empty page to a visible item with matching metadata', async ({
    onTestFinished,
  }) => {
    const viewer = await createTestUser()
    const feedId = await createTestRssFeedWithTiming((await createTestTopic()).id)
    await updateRssFeedById(feedId, { discoverable: false })
    await followRssFeed(viewer, feedId)
    const now = Date.now()
    const older = await createTestRssFeedItemWithUrl(feedId, {
      createdAt: new Date(now - 120_000),
    })
    onTestFinished(() => hardDeleteTestRssFeedItem(older.id))
    const newest = await createTestRssFeedItemWithUrl(feedId, {
      createdAt: new Date(now - 60_000),
    })
    onTestFinished(() => hardDeleteTestRssFeedItem(newest.id))
    await hideRssFeedItem(viewer, newest)

    const request = createRequest()
    await request.authenticateAs(viewer)
    const caller = { ...viewer, membership_plan: null }
    const feedType = 'follow_rss_feeds'
    const readPage = async (after?: string) => {
      const options = { limit: 1, ...(after ? { after } : {}) }
      const rest = await request
        .get(`/api/v1/feeds/rss_feed_items/${feedType}`)
        .query(options)
        .expect(200)
      const mcp = await callStructuredMcpTool(
        caller,
        'read_feed',
        optionArgs('rss_items', { feed_type: feedType, ...options }),
        ['feeds:read'],
      )
      expect(mcp.page_info).toEqual(rest.body.page_info)
      return { rest: rest.body, mcp }
    }

    const restore = overrideDynamicConfigFieldsForTest(rssFeedItemsWorkConfig, {
      feed_inspected_row_cap: 1,
    })
    try {
      const first = await readPage()
      expect(first.rest.results).toEqual([])
      expect(first.mcp.results).toEqual([])
      expect(first.mcp.page_info).toEqual({
        has_next_page: true,
        start_cursor: null,
        end_cursor: expect.any(String),
      })
      const after = (first.mcp.page_info as PageInfo).end_cursor
      if (!after) throw new Error('Expected an MCP continuation cursor')
      const second = await readPage(after)
      const match = expect.objectContaining({ entity_id: older.id })
      expect(second.rest.results).toEqual([match])
      expect(second.mcp.results).toEqual([match])
    } finally {
      restore()
    }
  })
})
