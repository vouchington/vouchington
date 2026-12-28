import { insertTestRssFeedDirect } from '@voucha/test-helpers'
import { setTestRssFeedDiscoverable } from '@voucha/test-helpers/entities/rss-feeds-discovery'
import { disableTestRssFeed } from '@voucha/test-helpers/entities/rss-feeds-state'
import { softDeleteTestRssFeed } from '@voucha/test-helpers/entities/url-ranking'
import { describe, expect, it } from 'vitest'
import { insertNotificationTestRssFeedItem } from '../../test-helpers/services/notifications/rss-feed-items.mts'
import { getRssFeedItemNotificationSnapshot } from './reconcile-rss-feed-item-snapshot.mts'

describe('getRssFeedItemNotificationSnapshot', () => {
  it.each([
    ['disabled', disableTestRssFeed],
    ['hidden from discovery', (feedId: string) => setTestRssFeedDiscoverable(feedId, false)],
    ['deleted', softDeleteTestRssFeed],
  ])('makes an item ineligible once its only feed is %s', async (_state, hide) => {
    const feed = await insertTestRssFeedDirect({})
    const itemId = await insertNotificationTestRssFeedItem(feed.id, 'Snapshot item')
    await expect(getRssFeedItemNotificationSnapshot(itemId)).resolves.toMatchObject({
      is_content_eligible: true,
    })

    await hide(feed.id)

    await expect(getRssFeedItemNotificationSnapshot(itemId)).resolves.toMatchObject({
      rss_feed_item_id: itemId,
      is_content_eligible: false,
    })
  })
})
