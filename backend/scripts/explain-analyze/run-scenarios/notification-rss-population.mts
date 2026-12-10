import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { reconcileNotificationsForRssFeedItem } from '@services/notifications/reconcile-rss-feed-item'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { NOTIFICATION_VISIBILITY_SEED as s } from '../seed-data/notification-visibility.mts'

const rssRecipientPageQuery = 'selectRssFeedItemNotificationRecipientPage'
const rssRecipientBatchQuery = 'insertRssFeedItemNotificationBatch'
const rssFeedSubscriptions = 'relation__user__subscribe__rss_feed'
const rssTopicSubscriptions = 'relation__user__subscribe_rss_feed_items__topic'
const rssFeedReverseIndex = 'idx_relation__user__subscribe__rss_feed__reverse_index'
// Allow one scan each for restoration and duplicate checks, plus writes by selected keys.
const notificationWriteBudget = (batchSize: number) => s.count * 2 + batchSize * 3

export async function runRssNotificationPopulationScenarios(
  subscriberIds: readonly string[],
  batchSize: number,
  cleanupCreatedNotifications: () => Promise<void>,
): Promise<void> {
  const subscriberCount = subscriberIds.length
  const cursorIndex = Math.floor(subscriberCount / 2) - 1
  const cursorUserId = subscriberIds[cursorIndex]!
  const lastUserId = subscriberIds[cursorIndex + batchSize]!

  registerScenarioContract('notification-rss-recipient-population', {
    seededRows: { [rssFeedSubscriptions]: subscriberCount },
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: [rssFeedReverseIndex],
        queryContains: rssRecipientPageQuery,
      },
      {
        kind: 'maxProcessedRows',
        relation: rssFeedSubscriptions,
        max: batchSize * 2,
      },
      { kind: 'maxProcessedRows', relation: 'relation__rss_feed_item__category__topic', max: 4 },
      {
        kind: 'maxProcessedRows',
        relation: rssTopicSubscriptions,
        max: batchSize * 2,
      },
      { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: 4 },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 20 },
      { kind: 'maxProcessedRows', relation: 'users', max: 5 },
      {
        kind: 'maxProcessedRows',
        relation: 'notifications',
        max: notificationWriteBudget(batchSize),
      },
    ],
  })
  await runAndCapture(
    'notification-rss-recipient-population',
    async () => {
      const result = await reconcileNotificationsForRssFeedItem(s.items[0]!, {
        afterUserId: cursorUserId,
        pageSize: batchSize,
        batchSize,
      })
      assert.equal(result.created, batchSize)
      assert.equal(result.nextAfterUserId, lastUserId)
    },
    undefined,
    [rssRecipientPageQuery, rssRecipientBatchQuery],
    {
      afterCapture: cleanupCreatedNotifications,
      exactCapturedNames: [rssRecipientPageQuery, rssRecipientBatchQuery],
    },
  )
  await captureHistoricalRssRecipientPopulation(
    subscriberIds,
    batchSize,
    cleanupCreatedNotifications,
  )
}

async function captureHistoricalRssRecipientPopulation(
  subscriberIds: readonly string[],
  batchSize: number,
  cleanupCreatedNotifications: () => Promise<void>,
): Promise<void> {
  const historicalBatchCount = 3
  const pageSize = batchSize * historicalBatchCount
  const topicSubscribers = subscriberIds.slice(1, pageSize + 1)
  await write(
    `/* seedHistoricalRssRecipientPopulation:feed */
      UPDATE relation__user__subscribe__rss_feed
      SET created_at = TIMESTAMPTZ '2028-01-01'
      WHERE object_id = $1 AND subject_id = ANY($2::uuid[])`,
    [s.feed, subscriberIds],
  )
  await write(
    `/* seedHistoricalRssRecipientPopulation:topic */
      UPDATE relation__user__subscribe_rss_feed_items__topic
      SET created_at = TIMESTAMPTZ '2028-01-01'
      WHERE object_id = $1 AND subject_id = ANY($2::uuid[])`,
    [s.topic, [subscriberIds[0]!, ...subscriberIds.slice(pageSize + 1)]],
  )
  await write(`/* analyzeHistoricalRssRecipientPopulation */
    ANALYZE relation__user__subscribe__rss_feed, relation__user__subscribe_rss_feed_items__topic`)

  const scenario = 'notification-rss-historical-recipient-population'
  const writeCaptures = Array.from({ length: historicalBatchCount }, (_, index) => index + 1)
  registerScenarioContract(scenario, {
    seededRows: {
      [rssFeedSubscriptions]: subscriberIds.length,
      [rssTopicSubscriptions]: subscriberIds.length,
    },
    expectations: [
      { kind: 'noSeqScan', relation: rssFeedSubscriptions },
      { kind: 'usesIndexes', indexes: [rssFeedReverseIndex], queryContains: rssRecipientPageQuery },
      {
        kind: 'maxProcessedRows',
        relation: rssFeedSubscriptions,
        max: subscriberIds.length,
        captureIndex: 0,
      },
      ...writeCaptures.flatMap(captureIndex =>
        [rssFeedSubscriptions, rssTopicSubscriptions].map(relation => ({
          kind: 'maxProcessedRows' as const,
          relation,
          max: batchSize,
          captureIndex,
        })),
      ),
      {
        kind: 'maxProcessedRows',
        relation: 'notifications',
        max: notificationWriteBudget(batchSize),
      },
    ],
  })
  await runAndCapture(
    scenario,
    async () => {
      const result = await reconcileNotificationsForRssFeedItem(s.items[0]!, {
        afterUserId: subscriberIds[0]!,
        pageSize,
        batchSize,
      })
      assert.equal(result.created, pageSize)
      assert.equal(result.nextAfterUserId, topicSubscribers.at(-1))
    },
    undefined,
    [rssRecipientPageQuery, rssRecipientBatchQuery],
    {
      afterCapture: cleanupCreatedNotifications,
      exactCapturedNames: [
        rssRecipientPageQuery,
        ...writeCaptures.map(() => rssRecipientBatchQuery),
      ],
    },
  )
}
