import { registerPostCommitAction, type TransactionQuery } from '@data-stores/psql'
import { invalidateSessionValidity } from '@data-stores/valkey/session-validity'

export type CleanupName =
  | 'email_address_login_tokens'
  | 'phone_number_login_tokens'
  | 'authentication_challenges'
  | 'user_sessions'
  | 'web_push_subscriptions'

export type Candidate = { id: string; user_id?: string; position_at: string | null }
export type Cursor = {
  cursor_at: string | null
  cursor_id: string | null
  cursor_partition_key: string | null
  sweep_cutoff_at: Date | null
}

async function listCandidates(
  query: TransactionQuery,
  name: 'user_sessions' | 'web_push_subscriptions',
  cutoff: Date,
  limit: number,
  cursor?: Cursor,
  lowerBoundDate?: Date,
): Promise<Candidate[]> {
  const parameters: unknown[] = [cutoff]
  if (lowerBoundDate) parameters.push(lowerBoundDate)
  if (cursor?.cursor_id) {
    parameters.push(cursor.cursor_at, cursor.cursor_id)
    if (name === 'web_push_subscriptions') parameters.push(cursor.cursor_partition_key)
  }
  parameters.push(limit)
  // PostgreSQL timestamps have microsecond precision; node-postgres Date parsing loses three digits.
  // lock-reason: prevents: an expired user_sessions row cascading a newly minted grant; writer: mintNativeSessionMcpToken writes oauth_grants.
  // lock-reason: prevents: a web_push_subscriptions tombstone deletion cascading a newly admitted receipt; writer: persistClaimedNotificationPushOutcome writes notification_push_intent_subscription_receipts.
  const { rows } = await query<Candidate>(
    name === 'user_sessions'
      ? lowerBoundDate
        ? cursor?.cursor_id
          ? `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT source.id, source.expires_at::text AS position_at
     FROM user_sessions source
     WHERE source.expires_at < $1::timestamptz
       AND source.expires_at >= $2::timestamptz
       AND (source.expires_at, source.id) > ($3::timestamptz, $4::uuid)
     ORDER BY source.expires_at, source.id LIMIT $5 FOR UPDATE OF source SKIP LOCKED`
          : `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT source.id, source.expires_at::text AS position_at
     FROM user_sessions source
     WHERE source.expires_at < $1::timestamptz
       AND source.expires_at >= $2::timestamptz
     ORDER BY source.expires_at, source.id LIMIT $3 FOR UPDATE OF source SKIP LOCKED`
        : cursor?.cursor_id
          ? `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT source.id, source.expires_at::text AS position_at
     FROM user_sessions source
     WHERE source.expires_at < $1::timestamptz
       AND (source.expires_at, source.id) > ($2::timestamptz, $3::uuid)
     ORDER BY source.expires_at, source.id LIMIT $4 FOR UPDATE OF source SKIP LOCKED`
          : `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT source.id, source.expires_at::text AS position_at
     FROM user_sessions source
     WHERE source.expires_at < $1::timestamptz
     ORDER BY source.expires_at, source.id LIMIT $2 FOR UPDATE OF source SKIP LOCKED`
      : lowerBoundDate
        ? cursor?.cursor_id
          ? `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT subscription.user_id, subscription.id, subscription.deleted_at::text AS position_at
     FROM web_push_subscriptions subscription
     WHERE subscription.deleted_at < $1::timestamptz AND subscription.deleted_at IS NOT NULL
       AND subscription.deleted_at >= $2::timestamptz
       AND (subscription.deleted_at, subscription.id, subscription.user_id) > ($3::timestamptz, $4::uuid, $5::uuid)
     ORDER BY subscription.deleted_at, subscription.id, subscription.user_id LIMIT $6 FOR UPDATE OF subscription SKIP LOCKED`
          : `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT subscription.user_id, subscription.id, subscription.deleted_at::text AS position_at
     FROM web_push_subscriptions subscription
     WHERE subscription.deleted_at < $1::timestamptz AND subscription.deleted_at IS NOT NULL
       AND subscription.deleted_at >= $2::timestamptz
     ORDER BY subscription.deleted_at, subscription.id, subscription.user_id LIMIT $3 FOR UPDATE OF subscription SKIP LOCKED`
        : cursor?.cursor_id
          ? `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT subscription.user_id, subscription.id, subscription.deleted_at::text AS position_at
     FROM web_push_subscriptions subscription
     WHERE subscription.deleted_at < $1::timestamptz AND subscription.deleted_at IS NOT NULL
       AND (subscription.deleted_at, subscription.id, subscription.user_id) > ($2::timestamptz, $3::uuid, $4::uuid)
     ORDER BY subscription.deleted_at, subscription.id, subscription.user_id LIMIT $5 FOR UPDATE OF subscription SKIP LOCKED`
          : `/* listAuthSessionRetentionCandidates */
     -- cross-partition: expiry and tombstone retention must inspect every partition through each child index
     SELECT subscription.user_id, subscription.id, subscription.deleted_at::text AS position_at
     FROM web_push_subscriptions subscription
     WHERE subscription.deleted_at < $1::timestamptz AND subscription.deleted_at IS NOT NULL
     ORDER BY subscription.deleted_at, subscription.id, subscription.user_id LIMIT $2 FOR UPDATE OF subscription SKIP LOCKED`,
    parameters,
  )
  return rows
}

export async function deleteProtectedAuthSessionPage(
  query: TransactionQuery,
  name: 'user_sessions' | 'web_push_subscriptions',
  sweepCutoff: Date,
  batchSize: number,
  cursor: Cursor | undefined,
  lowerBoundDate: Date | undefined,
): Promise<{ page: Candidate[]; deleted: number }> {
  const page = await listCandidates(query, name, sweepCutoff, batchSize, cursor, lowerBoundDate)
  if (page.length === 0) return { page, deleted: 0 }

  const ids = page.map(row => row.id)
  const result =
    name === 'web_push_subscriptions'
      ? await query(
          `/* deleteWebPushSubscriptionTombstonePage */
           DELETE FROM web_push_subscriptions subscription
           WHERE subscription.user_id = ANY($1::uuid[])
           AND (subscription.user_id, subscription.id) IN (
             SELECT * FROM unnest($1::uuid[], $2::uuid[])
           )
           AND NOT EXISTS (
             SELECT 1 FROM notification_push_intent_subscription_receipts receipt
             WHERE receipt.user_id = subscription.user_id
               AND receipt.subscription_id = subscription.id
           )`,
          [
            page.map(row => {
              if (!row.user_id) throw new Error('Push subscription candidate lacks user_id')
              return row.user_id
            }),
            ids,
          ],
        )
      : await query(
          `/* deleteAuthSessionRetentionPage */
           DELETE FROM user_sessions WHERE id = ANY($1::uuid[])`,
          [ids],
        )
  if (name === 'user_sessions')
    registerPostCommitAction(query, () => invalidateSessionValidity(ids))
  return { page, deleted: result.rowCount ?? 0 }
}
