import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { reconcileNotificationsForRssFeedItem } from '@services/notifications/reconcile-rss-feed-item'
import { collectPlanNodes } from '@vouchington/explain-plan'
import { results, repeatedResults } from '../capture-results.mts'
import { assertMaxProcessedRows } from '../plan-max-processed-rows.mts'
import { rssRecipientFixture } from './notification-rss-recipient-fixture.mts'
import { registerScenarioContract } from '../plan-expectations.mts'
import { continueAfterFailure } from '../scenario-failures.mts'
import {
  getCompletedScenarioIds,
  getExplainPlanCacheModes,
  runAndCapture,
} from '../run-support.mts'
import { NOTIFICATION_VISIBILITY_SEED as s } from '../seed-data/notification-visibility.mts'

const rssRecipientPageQuery = 'selectRssFeedItemNotificationRecipientPage'
const rssRecipientBatchQuery = 'insertRssFeedItemNotificationBatch'
const rssFeedSubscriptions = 'relation__user__subscribe__rss_feed'
const rssTopicSubscriptions = 'relation__user__subscribe_rss_feed_items__topic'
const rssFeedReverseIndex = 'idx_relation__user__subscribe__rss_feed__reverse_index'
// Allow one scan each for restoration and duplicate checks, plus writes by selected keys.
const notificationWriteBudget = (batchSize: number) => ({
  kind: 'maxProcessedRows' as const,
  relation: 'notifications',
  max: s.count * 2 + batchSize * 3,
})

export async function runRssNotificationPopulationScenarios(
  subscriberIds: readonly string[],
  batchSize: number,
  cleanupCreatedNotifications: () => Promise<void>,
): Promise<void> {
  const subscriberCount = subscriberIds.length
  const cursorIndex = Math.floor(subscriberCount / 2) - 1
  const cursorUserId = subscriberIds[cursorIndex]!
  const recipients = subscriberIds.slice(cursorIndex + 1, cursorIndex + 1 + batchSize)

  registerScenarioContract('notification-rss-recipient-population', {
    seededRows: { [rssFeedSubscriptions]: subscriberCount },
    expectations: [
      {
        kind: 'usesIndexes',
        indexes: [rssFeedReverseIndex],
        queryContains: rssRecipientPageQuery,
      },
      { kind: 'maxProcessedRows', relation: rssFeedSubscriptions, max: batchSize * 2 },
      { kind: 'maxProcessedRows', relation: 'relation__rss_feed_item__category__topic', max: 4 },
      {
        kind: 'maxProcessedRows',
        relation: rssTopicSubscriptions,
        max: batchSize * 2,
      },
      { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: 4 },
      { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 20 },
      { kind: 'maxProcessedRows', relation: 'users', max: 5 },
      notificationWriteBudget(batchSize),
    ],
  })
  await captureRssPage(
    'notification-rss-recipient-population',
    cursorUserId,
    recipients,
    batchSize,
    cleanupCreatedNotifications,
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
      notificationWriteBudget(batchSize),
    ],
  })
  await captureRssPage(
    scenario,
    subscriberIds[0]!,
    topicSubscribers,
    batchSize,
    cleanupCreatedNotifications,
  )
}

async function captureRssPage(
  scenario: string,
  afterUserId: string,
  recipients: readonly string[],
  batchSize: number,
  cleanupCreatedNotifications: () => Promise<void>,
): Promise<void> {
  const itemId = s.items[0]!
  const fixture = rssRecipientFixture(itemId, recipients, batchSize)
  const batches = recipients.length / batchSize
  const passes = [results, repeatedResults].map(plans => ({ plans, start: plans.length }))
  await fixture.seedPruned()
  try {
    await runAndCapture(
      scenario,
      async () => {
        const result = await reconcileNotificationsForRssFeedItem(itemId, {
          afterUserId,
          pageSize: recipients.length,
          batchSize,
        })
        assert.equal(result.created, fixture.expectedCreated)
        assert.equal(result.nextAfterUserId, recipients.at(-1))
      },
      undefined,
      [rssRecipientPageQuery, rssRecipientBatchQuery],
      {
        exactCapturedNames: [
          rssRecipientPageQuery,
          ...Array.from({ length: batches }, () => rssRecipientBatchQuery),
        ],
        afterCapture: async () => {
          await fixture.assertReconciled()
          // Each EXPLAIN rolls back to this same mix of pruned and absent rows.
          await cleanupCreatedNotifications()
          await fixture.seedPruned()
        },
      },
    )
    if (!getCompletedScenarioIds().includes(scenario)) return
    await continueAfterFailure(scenario, async () => {
      // Shape expectations are advisory. Enforce the work bound on both replay passes.
      for (const { plans, start } of passes) {
        const writes = plans.slice(start).filter(plan => plan.capture_index !== 0)
        for (const mode of getExplainPlanCacheModes()) {
          const modeWrites = writes.filter(plan => plan.plan_cache_mode === mode)
          assert.equal(modeWrites.length, batches, `${scenario} writes in ${mode}`)
          for (const plan of modeWrites)
            assertMaxProcessedRows(
              plan,
              collectPlanNodes(plan.plan),
              notificationWriteBudget(batchSize),
            )
        }
      }
    })
  } finally {
    await cleanupCreatedNotifications()
  }
}
