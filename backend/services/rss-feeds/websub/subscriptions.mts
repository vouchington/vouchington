import { randomBytes } from 'node:crypto'
import { read, write, type QueryOptions } from '@data-stores/psql'
import { decryptSecret, encryptSecret } from '@modules/token-secrets'
import sql from 'sql-template-strings'
import type { WebsubHub } from './discover-hub.mts'

const SECRET_PURPOSE = 'rss-feed-websub-subscription'
const MAX_ERROR_LENGTH = 1024

export type WebsubSubscriptionRequest = WebsubHub & { id: string; secret: string }

/**
 * Makes the stored subscription match the hub the feed advertises now. A changed hub or topic gets a
 * new id and secret, so the old callback URL stops working. The sweep sends the request.
 */
export async function syncWebsubSubscription(
  rssFeedId: string,
  hub: WebsubHub | null,
  options: { isNotModified: boolean },
): Promise<void> {
  const { rows } = await read<{ hub_url: string; topic_url: string }>(
    sql`/* getWebsubSubscriptionHub */
      SELECT hub_url, topic_url FROM rss_feed_websub_subscriptions WHERE rss_feed_id = ${rssFeedId}`,
  )
  const current = rows[0]
  if (!hub && !current) return
  if (hub && current?.hub_url === hub.hubUrl && current.topic_url === hub.topicUrl) return
  // A 304 can leave out links that the full response has, so it never replaces or removes one.
  if (current && options.isNotModified) return

  if (!hub) {
    await write(
      sql`/* deleteWebsubSubscription */
        DELETE FROM rss_feed_websub_subscriptions WHERE rss_feed_id = ${rssFeedId}`,
    )
    return
  }
  const secret = encryptSecret(randomBytes(32).toString('hex'), SECRET_PURPOSE)
  // Selecting from the state row skips a feed that was disabled during this fetch.
  await write(
    sql`/* upsertWebsubSubscription */
      INSERT INTO rss_feed_websub_subscriptions AS subscription
        (rss_feed_id, hub_url, topic_url, secret_ciphertext)
      SELECT rss_feed_id, ${hub.hubUrl}, ${hub.topicUrl}, ${secret}
      FROM rss_feed_fetch_states WHERE rss_feed_id = ${rssFeedId}
      ON CONFLICT (rss_feed_id) DO UPDATE SET
        id = EXCLUDED.id,
        hub_url = EXCLUDED.hub_url,
        topic_url = EXCLUDED.topic_url,
        secret_ciphertext = EXCLUDED.secret_ciphertext,
        attempt_count = 0,
        next_attempt_at = CURRENT_TIMESTAMP,
        requested_at = NULL,
        verified_at = NULL,
        lease_expires_at = NULL,
        last_error_message = NULL
      WHERE (subscription.hub_url, subscription.topic_url)
        IS DISTINCT FROM (EXCLUDED.hub_url, EXCLUDED.topic_url)`,
  )
}

export async function getDueWebsubSubscriptionIds(
  limit: number,
  options?: QueryOptions,
): Promise<string[]> {
  const { rows } = await read<{ id: string }>(
    sql`/* getDueWebsubSubscriptionIds */
      SELECT id FROM rss_feed_websub_subscriptions
      WHERE next_attempt_at <= CURRENT_TIMESTAMP
      ORDER BY next_attempt_at, id
      LIMIT ${limit}`,
    options,
  )
  return rows.map(row => row.id)
}

/**
 * Takes a due subscription and schedules its retry, before the request is sent: a hub may verify
 * while the request is still open, and a repeated job must not send a second one.
 */
export async function claimWebsubSubscriptionRequest(
  id: string,
): Promise<WebsubSubscriptionRequest | null> {
  const { rows } = await write<{
    id: string
    hub_url: string
    topic_url: string
    secret_ciphertext: string
  }>(
    sql`/* claimWebsubSubscriptionRequest */
      UPDATE rss_feed_websub_subscriptions SET
        requested_at = CURRENT_TIMESTAMP,
        attempt_count = attempt_count + 1,
        next_attempt_at = CURRENT_TIMESTAMP
          + LEAST(interval '15 minutes' * power(2, LEAST(attempt_count, 10)), interval '1 day')
      WHERE id = ${id} AND next_attempt_at <= CURRENT_TIMESTAMP
      RETURNING id, hub_url, topic_url, secret_ciphertext`,
  )
  const row = rows[0]
  return row
    ? {
        id: row.id,
        hubUrl: row.hub_url,
        topicUrl: row.topic_url,
        secret: decryptSecret(row.secret_ciphertext, SECRET_PURPOSE),
      }
    : null
}

export async function recordWebsubRequestFailure(id: string, message: string): Promise<void> {
  await write(
    sql`/* recordWebsubRequestFailure */
      UPDATE rss_feed_websub_subscriptions
      SET last_error_message = ${toErrorMessage(message)}
      WHERE id = ${id}`,
  )
}

/** Accepts the hub's verification of a request we sent in the last day. Renews at 2/3 of the lease. */
export async function verifyWebsubSubscription(input: {
  id: string
  topicUrl: string
  leaseSeconds: number
}): Promise<boolean> {
  const { rowCount } = await write(
    sql`/* verifyWebsubSubscription */
      UPDATE rss_feed_websub_subscriptions SET
        verified_at = CURRENT_TIMESTAMP,
        lease_expires_at = CURRENT_TIMESTAMP + make_interval(secs => ${input.leaseSeconds}),
        next_attempt_at = CURRENT_TIMESTAMP
          + GREATEST(make_interval(secs => ${input.leaseSeconds} * 2 / 3.0), interval '1 hour'),
        attempt_count = 0,
        last_error_message = NULL
      WHERE id = ${input.id}
        AND topic_url = ${input.topicUrl}
        AND requested_at > CURRENT_TIMESTAMP - interval '1 day'`,
  )
  return rowCount === 1
}

/** Records that the hub refused or ended the subscription. We ask again after a week. */
export async function denyWebsubSubscription(input: {
  id: string
  topicUrl: string
  reason: string | null
}): Promise<boolean> {
  const { rowCount } = await write(
    sql`/* denyWebsubSubscription */
      UPDATE rss_feed_websub_subscriptions SET
        verified_at = NULL,
        lease_expires_at = NULL,
        next_attempt_at = CURRENT_TIMESTAMP + interval '7 days',
        last_error_message = ${toErrorMessage(`Denied by hub: ${input.reason || 'no reason given'}`)}
      WHERE id = ${input.id} AND topic_url = ${input.topicUrl}`,
  )
  return rowCount === 1
}

export async function getWebsubDeliveryTarget(
  id: string,
): Promise<{ rssFeedId: string; secret: string } | null> {
  const { rows } = await read<{ rss_feed_id: string; secret_ciphertext: string }>(
    sql`/* getWebsubDeliveryTarget */
      SELECT rss_feed_id, secret_ciphertext FROM rss_feed_websub_subscriptions WHERE id = ${id}`,
  )
  const row = rows[0]
  return row
    ? {
        rssFeedId: row.rss_feed_id,
        secret: decryptSecret(row.secret_ciphertext, SECRET_PURPOSE),
      }
    : null
}

// PostgreSQL text cannot hold NUL, and the hub chooses this text.
function toErrorMessage(message: string): string {
  return message.replaceAll('\0', '').slice(0, MAX_ERROR_LENGTH) || 'Unknown error'
}
