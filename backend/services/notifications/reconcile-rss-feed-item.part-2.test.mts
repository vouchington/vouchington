import { describe, expect, it } from 'vitest'
import { bookmarkEntity } from '@services/bookmarks/upsert'
import { listNotifications } from './list.mts'
import { markNotificationRead } from './mutations.mts'
import { reconcileNotificationsForRssFeedItem } from './reconcile-rss-feed-item.mts'
import { insertNotificationTestRssFeedItem } from '../../test-helpers/services/notifications/rss-feed-items.mts'
import { beforeWritePoolCheckout } from '../../test-helpers/write-pool-probe.mts'
import {
  createTestUser,
  insertTestRssFeedDirect,
  setEntityRelationCreatedAt,
  softDeleteRssFeedItemsForTest,
} from '@voucha/test-helpers'

describe('RSS notification reconciliation', () => {
  it('prunes unread RSS notifications for deleted items while preserving read rows', async () => {
    const unreadSubscriber = await createTestUser()
    const readSubscriber = await createTestUser()
    const feed = await insertTestRssFeedDirect({})
    if (!unreadSubscriber || !readSubscriber || !feed) throw new Error('Failed to create fixtures')

    await bookmarkEntity(unreadSubscriber, 'rss_feed', { id: feed.id }, 'subscribe')
    await bookmarkEntity(readSubscriber, 'rss_feed', { id: feed.id }, 'subscribe')
    const subscribedAt = new Date(Date.now() - 60_000)
    await setEntityRelationCreatedAt(
      'relation__user__subscribe__rss_feed',
      unreadSubscriber.id,
      feed.id,
      subscribedAt,
    )
    await setEntityRelationCreatedAt(
      'relation__user__subscribe__rss_feed',
      readSubscriber.id,
      feed.id,
      subscribedAt,
    )

    const itemId = await insertNotificationTestRssFeedItem(feed.id, 'Deleted RSS item')
    await expect(reconcileNotificationsForRssFeedItem(itemId)).resolves.toMatchObject({
      created: 2,
      pruned: 0,
    })

    const readNotificationsBeforeDelete = await listNotifications(readSubscriber.id)
    await markNotificationRead(readSubscriber.id, readNotificationsBeforeDelete.results[0]!.id)
    await softDeleteRssFeedItemsForTest([itemId])

    await expect(reconcileNotificationsForRssFeedItem(itemId)).resolves.toMatchObject({
      created: 0,
      pruned: 1,
    })

    expect((await listNotifications(unreadSubscriber.id)).results).toHaveLength(0)
    expect((await listNotifications(readSubscriber.id)).results).toHaveLength(1)
  })
  it('rechecks a selected RSS subscriber before writing the later batch', async () => {
    const feed = await insertTestRssFeedDirect({})
    const subscribers = await Promise.all([createTestUser(), createTestUser()])
    const [first, second] = subscribers.toSorted((a, b) => a.id.localeCompare(b.id))
    const itemCreatedAt = new Date(Date.now() - 2_000)
    const subscribedAt = new Date(itemCreatedAt.getTime() - 1_000)
    await Promise.all(
      subscribers.map(async subscriber => {
        await bookmarkEntity(subscriber, 'rss_feed', { id: feed.id }, 'subscribe')
        await setEntityRelationCreatedAt(
          'relation__user__subscribe__rss_feed',
          subscriber.id,
          feed.id,
          subscribedAt,
        )
      }),
    )
    const itemId = await insertNotificationTestRssFeedItem(
      feed.id,
      'RSS eligibility recheck',
      itemCreatedAt,
    )
    const result = await beforeWritePoolCheckout(
      () => reconcileNotificationsForRssFeedItem(itemId, { batchSize: 1 }),
      async checkout => {
        // The page and first batch both finished. Correct the second subscriber's start time.
        if (checkout === 3) {
          await setEntityRelationCreatedAt(
            'relation__user__subscribe__rss_feed',
            second!.id,
            feed.id,
            new Date(itemCreatedAt.getTime() + 1_000),
          )
        }
      },
    )
    expect(result).toMatchObject({ created: 1 })
    expect(result.nextAfterUserId).toBeUndefined()
    expect((await listNotifications(first!.id)).results).toHaveLength(1)
    expect((await listNotifications(second!.id)).results).toHaveLength(0)
  })
})
