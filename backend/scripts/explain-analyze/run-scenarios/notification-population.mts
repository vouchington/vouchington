import assert from 'node:assert/strict'
import { write } from '@data-stores/psql'
import { reconcileNotificationsForPost } from '@services/notifications/reconcile-post'
import { reconcileNotificationsForRssFeedItem } from '@services/notifications/reconcile-rss-feed-item'
import { registerScenarioContract } from '../plan-expectations.mts'
import { runAndCapture } from '../run-support.mts'
import { NOTIFICATION_VISIBILITY_SEED as s } from '../seed-data/notification-visibility.mts'

const subscriberCount = 10_000
const batchSize = 100
const subscriberIds = Array.from(
  { length: subscriberCount },
  (_, index) => `01ff0000-fe00-7000-8000-${index.toString(16).padStart(12, '0')}`,
)
const cursorIndex = 4999
const cursorUserId = subscriberIds[cursorIndex]!
const lastUserId = subscriberIds[cursorIndex + batchSize]!

/** Capture a continuation on a dense author/feed and topic subscription range. */
export async function runNotificationPopulationScenarios(): Promise<void> {
  await cleanupSubscribers()
  try {
    await seedSubscribers()
    await analyzeSubscriptions()
    registerScenarioContract('notification-post-recipient-population', {
      seededRows: { relation__user__subscribe__user: subscriberCount },
      expectations: [
        { kind: 'noSeqScan', relation: 'relation__user__subscribe__user' },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__user__subscribe__user',
          max: batchSize * 2,
        },
        { kind: 'maxProcessedRows', relation: 'relation__post__category__topic', max: 4 },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__user__subscribe_posts__topic',
          max: batchSize * 2,
        },
        { kind: 'maxProcessedRows', relation: 'posts', max: 20 },
        { kind: 'maxProcessedRows', relation: 'users', max: 5 },
      ],
    })
    await runAndCapture(
      'notification-post-recipient-population',
      async () => {
        const result = await reconcileNotificationsForPost(s.posts[0]!, {
          afterUserId: cursorUserId,
          pageSize: batchSize,
          batchSize,
        })
        assert.equal(result.created, batchSize)
        assert.equal(result.nextAfterUserId, lastUserId)
      },
      undefined,
      'insertPostNotificationBatch',
      { afterCapture: cleanupCreatedNotifications },
    )

    registerScenarioContract('notification-rss-recipient-population', {
      seededRows: { relation__user__subscribe__rss_feed: subscriberCount },
      expectations: [
        {
          kind: 'usesIndexes',
          indexes: ['idx_relation__user__subscribe__rss_feed__reverse_index'],
        },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__user__subscribe__rss_feed',
          max: batchSize * 2,
        },
        { kind: 'maxProcessedRows', relation: 'relation__rss_feed_item__category__topic', max: 4 },
        {
          kind: 'maxProcessedRows',
          relation: 'relation__user__subscribe_rss_feed_items__topic',
          max: batchSize * 2,
        },
        { kind: 'maxProcessedRows', relation: 'rss_feed_item_sources', max: 4 },
        { kind: 'maxProcessedRows', relation: 'rss_feed_items', max: 20 },
        { kind: 'maxProcessedRows', relation: 'users', max: 5 },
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
      'insertRssFeedItemNotificationBatch',
      { afterCapture: cleanupCreatedNotifications },
    )
  } finally {
    await cleanupSubscribers()
    await analyzeSubscriptions()
  }
}

async function analyzeSubscriptions(): Promise<void> {
  await write(`/* analyzeNotificationPopulationSubscriptions */
    ANALYZE relation__user__subscribe__user, relation__user__subscribe_posts__topic,
      relation__user__subscribe__rss_feed, relation__user__subscribe_rss_feed_items__topic`)
}

async function seedSubscribers(): Promise<void> {
  await write(
    `/* seedNotificationPopulation:users */ INSERT INTO users (id, username)
      SELECT id, 'notif-population-' || ordinal
      FROM UNNEST($1::uuid[]) WITH ORDINALITY AS subscriber(id, ordinal)`,
    [subscriberIds],
  )
  await write(
    `/* seedNotificationPopulation:postSubscription */
      INSERT INTO relation__user__subscribe__user (subject_id, object_id, created_at)
      SELECT id, $2, TIMESTAMPTZ '2020-01-01' FROM UNNEST($1::uuid[]) subscriber(id)`,
    [subscriberIds, s.user],
  )
  await write(
    `/* seedNotificationPopulation:rssSubscription */
      INSERT INTO relation__user__subscribe__rss_feed (subject_id, object_id, created_at)
      SELECT id, $2, TIMESTAMPTZ '2020-01-01' FROM UNNEST($1::uuid[]) subscriber(id)`,
    [subscriberIds, s.feed],
  )
  await write(
    `/* seedNotificationPopulation:postTopic */
      INSERT INTO relation__post__category__topic
        (subject_id, object_id, created_by_id, votes_score_up, votes_count_up)
      VALUES ($1, $2, $3, 1, 1)`,
    [s.posts[0], s.topic, s.user],
  )
  await write(
    `/* seedNotificationPopulation:itemTopic */
      INSERT INTO relation__rss_feed_item__category__topic
        (subject_id, object_id, created_by_id, votes_score_up, votes_count_up)
      VALUES ($1, $2, $3, 1, 1)`,
    [s.items[0], s.topic, s.user],
  )
  await write(
    `/* seedNotificationPopulation:postTopicSubscription */
      INSERT INTO relation__user__subscribe_posts__topic (subject_id, object_id, created_at)
      SELECT id, $2, TIMESTAMPTZ '2020-01-01' FROM UNNEST($1::uuid[]) subscriber(id)`,
    [subscriberIds, s.topic],
  )
  await write(
    `/* seedNotificationPopulation:itemTopicSubscription */
      INSERT INTO relation__user__subscribe_rss_feed_items__topic (subject_id, object_id, created_at)
      SELECT id, $2, TIMESTAMPTZ '2020-01-01' FROM UNNEST($1::uuid[]) subscriber(id)`,
    [subscriberIds, s.topic],
  )
}

async function cleanupCreatedNotifications(): Promise<void> {
  await write(
    '/* cleanupNotificationPopulation:notifications */ DELETE FROM notifications WHERE user_id = ANY($1::uuid[])',
    [subscriberIds],
  )
}

async function cleanupSubscribers(): Promise<void> {
  await cleanupCreatedNotifications()
  await write(
    '/* cleanupNotificationPopulation:postSubscription */ DELETE FROM relation__user__subscribe__user WHERE subject_id = ANY($1::uuid[]) AND object_id = $2',
    [subscriberIds, s.user],
  )
  await write(
    '/* cleanupNotificationPopulation:rssSubscription */ DELETE FROM relation__user__subscribe__rss_feed WHERE subject_id = ANY($1::uuid[]) AND object_id = $2',
    [subscriberIds, s.feed],
  )
  await write(
    '/* cleanupNotificationPopulation:postTopicSubscription */ DELETE FROM relation__user__subscribe_posts__topic WHERE subject_id = ANY($1::uuid[]) AND object_id = $2',
    [subscriberIds, s.topic],
  )
  await write(
    '/* cleanupNotificationPopulation:itemTopicSubscription */ DELETE FROM relation__user__subscribe_rss_feed_items__topic WHERE subject_id = ANY($1::uuid[]) AND object_id = $2',
    [subscriberIds, s.topic],
  )
  await write(
    '/* cleanupNotificationPopulation:postTopic */ DELETE FROM relation__post__category__topic WHERE subject_id = $1 AND object_id = $2',
    [s.posts[0], s.topic],
  )
  await write(
    '/* cleanupNotificationPopulation:itemTopic */ DELETE FROM relation__rss_feed_item__category__topic WHERE subject_id = $1 AND object_id = $2',
    [s.items[0], s.topic],
  )
  await write(
    '/* cleanupNotificationPopulation:users */ DELETE FROM users WHERE id = ANY($1::uuid[])',
    [subscriberIds],
  )
  await write(
    '/* cleanupNotificationPopulation:identities */ DELETE FROM retained_user_identities WHERE id = ANY($1::uuid[])',
    [subscriberIds],
  )
}
