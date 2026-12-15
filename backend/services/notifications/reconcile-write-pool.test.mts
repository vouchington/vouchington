import { describe, expect, it, onTestFinished } from 'vitest'
import { bookmarkEntity } from '@services/bookmarks/upsert'
import { background } from '@queues/background/queues'
import { NOTIFICATIONS_DELIVER_PUSH_INTENT_JOB } from '@queues/background/enqueues/notifications-jobs'
import {
  createRandomString,
  createTestUser,
  getTestNotificationPushIntent,
  insertTestPost,
  insertTestRssFeedDirect,
  setEntityRelationCreatedAt,
} from '@voucha/test-helpers'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { holdQueueBulkAdmission } from '@voucha/test-helpers/queue-admission-hold'
import {
  beforeWritePoolCheckout,
  probeWritePool,
  withOnlyOneWritePoolClientAvailable,
} from '../../test-helpers/write-pool-probe.mts'
import { insertNotificationTestRssFeedItem } from '../../test-helpers/services/notifications/rss-feed-items.mts'
import { reconcileNotificationsForPost } from './reconcile-post.mts'
import { reconcileNotificationsForRssFeedItem } from './reconcile-rss-feed-item.mts'
import { listNotifications } from './list.mts'
import { notificationsWorkConfig } from './work-limits.mts'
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

    let deliveries: number[] = []
    const result = await withOnlyOneWritePoolClientAvailable(() =>
      reconcileNotificationsForPost(postId, {
        onCreatedNotifications: async batch => {
          expect(batch.map(row => row.user_id)).toEqual([subscriber.id])
          const probe = await probeWritePool(7155)
          deliveries = [...deliveries, probe!]
        },
      }),
    )

    expect(result.created).toBe(1)
    expect(deliveries).toEqual([7155])
  })

  it('releases the write connection between RSS recipient batches and before delivery', async () => {
    const { itemId } = await insertSubscribedFeedItem()
    let probesBetweenBatches: number[] = []
    let checkoutsBeforeDelivery: number[] = []
    let lastCheckout = 0
    const result = await withOnlyOneWritePoolClientAvailable(() =>
      beforeWritePoolCheckout(
        () =>
          reconcileNotificationsForRssFeedItem(itemId, {
            afterUserId: '00000000-0000-0000-0000-000000000000',
            batchSize: 1,
            pageSize: 2,
            onCreatedNotifications: async batch => {
              checkoutsBeforeDelivery = [...checkoutsBeforeDelivery, lastCheckout]
              expect(batch).toHaveLength(1)
              expect(await probeWritePool(7155)).toBe(7155)
            },
          }),
        async checkout => {
          lastCheckout = checkout
          // The snapshot uses the first checkout; the third starts the second recipient batch.
          if (checkout === 3) {
            const probe = await probeWritePool(checkout)
            probesBetweenBatches = [...probesBetweenBatches, probe!]
          }
        },
      ),
    )

    expect(result.created).toBe(2)
    expect(probesBetweenBatches).toEqual([3])
    expect(checkoutsBeforeDelivery).toEqual([3, 4])
  })

  it('reports the checkout failure after one attempt when push admission also fails', async () => {
    const { itemId } = await insertSubscribedFeedItem()
    const timeout = new Error('timeout exceeded when trying to connect')
    const admissionError = new Error('push admission unavailable')
    let checkouts: number[] = []
    let attemptedBatchSizes: number[] = []
    await expect(
      beforeWritePoolCheckout(
        () =>
          reconcileNotificationsForRssFeedItem(itemId, {
            batchSize: 1,
            pageSize: 2,
            onCreatedNotifications: batch => {
              attemptedBatchSizes = [...attemptedBatchSizes, batch.length]
              throw admissionError
            },
          }),
        checkout => {
          checkouts = [...checkouts, checkout]
          if (checkout === 3) throw timeout
        },
      ),
    ).rejects.toBe(timeout)
    expect(checkouts).toEqual([1, 2, 3])
    expect(attemptedBatchSizes).toEqual([1])
  })

  it('admits pushes for the committed RSS batch before reporting the next checkout failure', async () => {
    const { itemId, subscriberIds } = await insertSubscribedFeedItem()
    const [firstUserId, secondUserId] = subscriberIds
    onTestFinished(
      overrideDynamicConfigFieldsForTest(notificationsWorkConfig, { reconcile_batch_size: 1 }),
    )
    const timeout = new Error('timeout exceeded when trying to connect')
    const admission = holdQueueBulkAdmission(
      background,
      NOTIFICATIONS_DELIVER_PUSH_INTENT_JOB.name,
      data =>
        typeof data === 'object' &&
        data !== null &&
        'userId' in data &&
        data.userId === firstUserId,
    )
    await withOnlyOneWritePoolClientAvailable(async () => {
      let settled = false
      const failure = beforeWritePoolCheckout(
        () => processReconcileRssFeedItemNotifications({ rssFeedItemId: itemId, pageSize: 2 }),
        checkout => {
          if (checkout === 3) throw timeout
        },
      )
        .catch((err: unknown) => err)
        .finally(() => {
          settled = true
        })
      try {
        const firstEvent = await Promise.race([
          admission.entered.then(() => 'delivery admission'),
          failure.then(() => 'processor failure'),
        ])
        expect(firstEvent).toBe('delivery admission')
        expect(await probeWritePool(7373)).toBe(7373)
        const { results } = await listNotifications(firstUserId)
        expect(results).toHaveLength(1)
        const notificationId = results[0]!.id
        await expect(
          getTestNotificationPushIntent(firstUserId, notificationId),
        ).resolves.toMatchObject({
          status: 'pending',
        })
        expect((await listNotifications(secondUserId)).results).toHaveLength(0)
        expect(settled).toBe(false)
        admission.release()
        const jobs = await admission.admitted
        expect(jobs.map(job => job.data)).toEqual([{ userId: firstUserId, notificationId }])
        await expect(failure).resolves.toBe(timeout)
      } finally {
        admission.restore()
        await failure
      }
    })
  })
})

async function insertSubscribedFeedItem() {
  const feed = await insertTestRssFeedDirect({})
  if (!feed) throw new Error('Failed to create test feed')
  const itemCreatedAt = new Date()
  const subscribers = [await createTestUser(), await createTestUser()]
  for (const subscriber of subscribers) {
    await bookmarkEntity(subscriber, 'rss_feed', { id: feed.id }, 'subscribe')
    await setEntityRelationCreatedAt(
      'relation__user__subscribe__rss_feed',
      subscriber.id,
      feed.id,
      new Date(itemCreatedAt.getTime() - 1_000),
    )
  }
  const itemId = await insertNotificationTestRssFeedItem(
    feed.id,
    'RSS write pool probe',
    itemCreatedAt,
  )
  const subscriberIds = subscribers.map(subscriber => subscriber.id).toSorted() as [string, string]
  return { itemId, subscriberIds }
}
