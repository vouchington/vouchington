// Goes through the real service path. The source-relative import avoids a workspace cycle, so import
// this file directly and not through the main test-helper barrel.
import { read, write } from '@data-stores/psql'
import {
  claimWebsubSubscriptionRequest,
  syncWebsubSubscription,
} from '../services/rss-feeds/websub/subscriptions.mts'
import sql from 'sql-template-strings'
import { ensureTestRssFeedEnabled } from './entities/rss-feeds-state.mts'
import { insertTestRssFeedDirect } from './entities/rss-feeds.mts'

export type TestWebsubSubscription = {
  id: string
  hub_url: string
  topic_url: string
  attempt_count: number
  next_attempt_at: Date
  verified_at: Date | null
  lease_expires_at: Date | null
  last_error_message: string | null
}

export async function getTestWebsubSubscription(
  rssFeedId: string,
): Promise<TestWebsubSubscription | null> {
  const { rows } = await read<TestWebsubSubscription>(
    sql`/* getTestWebsubSubscription */
      SELECT id, hub_url, topic_url, attempt_count, next_attempt_at, verified_at,
        lease_expires_at, last_error_message
      FROM rss_feed_websub_subscriptions WHERE rss_feed_id = ${rssFeedId}`,
  )
  return rows[0] ?? null
}

/** An enabled feed with a discovered hub that has not been asked yet. */
export async function createTestWebsubSubscription(
  hub: { hubUrl?: string; topicUrl?: string } = {},
): Promise<{ rssFeedId: string; id: string; hubUrl: string; topicUrl: string }> {
  const { id: rssFeedId } = await insertTestRssFeedDirect({})
  await ensureTestRssFeedEnabled(rssFeedId)
  const hubUrl = hub.hubUrl ?? 'https://hub.example/'
  const topicUrl = hub.topicUrl ?? `https://publisher.example/${rssFeedId}`
  await syncWebsubSubscription(rssFeedId, { hubUrl, topicUrl }, { isNotModified: false })
  const subscription = await getTestWebsubSubscription(rssFeedId)
  return { rssFeedId, id: subscription!.id, hubUrl, topicUrl }
}

/** The same, after the request was sent. Returns the secret that the hub received. */
export async function createTestRequestedWebsubSubscription() {
  const subscription = await createTestWebsubSubscription()
  const request = await claimWebsubSubscriptionRequest(subscription.id)
  return { ...subscription, secret: request!.secret }
}

export async function makeTestWebsubSubscriptionDue(
  id: string,
  dueAt = new Date(Date.now() - 1000),
): Promise<void> {
  await write(
    sql`/* makeTestWebsubSubscriptionDue */
      UPDATE rss_feed_websub_subscriptions
      SET next_attempt_at = ${dueAt} WHERE id = ${id}`,
  )
}

export async function ageTestWebsubRequest(id: string): Promise<void> {
  await write(
    sql`/* ageTestWebsubRequest */
      UPDATE rss_feed_websub_subscriptions
      SET requested_at = CURRENT_TIMESTAMP - interval '2 days' WHERE id = ${id}`,
  )
}
