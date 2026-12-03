import { describe, expect, it } from 'vitest'
import { bookmarkEntity } from '@services/bookmarks/upsert'
import {
  createRandomString,
  createTestUser,
  insertTestPost,
  insertTestRssFeedDirect,
  setEntityRelationCreatedAt,
} from '@voucha/test-helpers'
import {
  beforeWritePoolCheckout,
  probeWritePool,
  withOnlyOneWritePoolClientAvailable,
} from '../../test-helpers/write-pool-probe.mts'
import { insertNotificationTestRssFeedItem } from '../../test-helpers/services/notifications/rss-feed-items.mts'
import { reconcileNotificationsForPost } from './reconcile-post.mts'
import { reconcileNotificationsForRssFeedItem } from './reconcile-rss-feed-item.mts'
import { processReconcileRssFeedItemNotifications } from '../../workers/notifications/processors.mts'

describe('notification reconciliation and the write pool', () => {
  it('lets another write use the only pool connection while delivering a notification', async () => {
    const author = await createTestUser()
    const subscriber = await createTestUser()
    const postCreatedAt = new Date()
    await bookmarkEntity(subscriber, 'user', { id: author.id }, 'subscribe')
    await setEntityRelationCreatedAt(
      'relation__user__subscribe__user',
      subscriber.id,
      author.id,
      new Date(postCreatedAt.getTime() - 1_000),
    )
    const postId = await insertTestPost({
      createdById: author.id,
      createdAt: postCreatedAt,
      title: 'Delivery pool probe',
      markdown: 'Test delivery while another write needs the connection.',
      slug: `notification-pool-probe-${createRandomString(10)}`,
    })

    const deliveries: number[] = []
    const result = await withOnlyOneWritePoolClientAvailable(() =>
      reconcileNotificationsForPost(postId, {
        onCreatedNotifications: async batch => {
          expect(batch.map(row => row.user_id)).toEqual([subscriber.id])
          deliveries.push((await probeWritePool(7155))!)
        },
      }),
    )

    expect(result.created).toBe(1)
    expect(deliveries).toEqual([7155])
  })

  it('releases the write connection between RSS recipient batches and before delivery', async () => {
    const itemId = await insertSubscribedFeedItem()
    const probesBetweenBatches: number[] = []
    const checkoutsBeforeDelivery: number[] = []
    let lastCheckout = 0
    const result = await withOnlyOneWritePoolClientAvailable(() =>
      beforeWritePoolCheckout(
        () =>
          reconcileNotificationsForRssFeedItem(itemId, {
            afterUserId: '00000000-0000-0000-0000-000000000000',
            batchSize: 1,
            pageSize: 2,
            onCreatedNotifications: async batch => {
              checkoutsBeforeDelivery.push(lastCheckout)
              expect(batch).toHaveLength(1)
              expect(await probeWritePool(7155)).toBe(7155)
            },
          }),
        async checkout => {
          lastCheckout = checkout
          // The snapshot uses the first checkout; the third starts the second recipient batch.
          if (checkout === 3) probesBetweenBatches.push((await probeWritePool(checkout))!)
        },
      ),
    )

    expect(result.created).toBe(2)
    expect(probesBetweenBatches).toEqual([3])
    expect(checkoutsBeforeDelivery).toEqual([3, 4])
  })

  it('surfaces an RSS batch checkout timeout to the worker after one attempt', async () => {
    const itemId = await insertSubscribedFeedItem()
    const timeout = new Error('timeout exceeded when trying to connect')
    const checkouts: number[] = []
    await expect(
      beforeWritePoolCheckout(
        () =>
          processReconcileRssFeedItemNotifications({
            rssFeedItemId: itemId,
          }),
        checkout => {
          checkouts.push(checkout)
          if (checkout === 2) throw timeout
        },
      ),
    ).rejects.toBe(timeout)
    expect(checkouts).toEqual([1, 2])
  })
})

async function insertSubscribedFeedItem(): Promise<string> {
  const feed = await insertTestRssFeedDirect({})
  if (!feed) throw new Error('Failed to create test feed')
  const itemCreatedAt = new Date()
  for (const subscriber of [await createTestUser(), await createTestUser()]) {
    await bookmarkEntity(subscriber, 'rss_feed', { id: feed.id }, 'subscribe')
    await setEntityRelationCreatedAt(
      'relation__user__subscribe__rss_feed',
      subscriber.id,
      feed.id,
      new Date(itemCreatedAt.getTime() - 1_000),
    )
  }
  return insertNotificationTestRssFeedItem(feed.id, 'RSS write pool probe', itemCreatedAt)
}
