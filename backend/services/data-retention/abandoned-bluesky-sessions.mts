import { beginTransaction } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { lockUsersForShare } from '@services/user-deletions/active-user-mutation-lock'
import { buildBlueskyAuthorizationExpiryPredicate } from './bluesky-authorization-expiry-predicate.mts'

type ExpiredAuthorization = {
  id: string
  user_id: string
}

export async function deleteAbandonedBlueskyLinkSessionBatch(
  cutoffDate: Date,
  batchSize: number,
  lowerBoundDate?: Date,
): Promise<number> {
  return deleteExpiredAuthorizations(
    ['pending', 'callback_claimed'],
    cutoffDate,
    batchSize,
    lowerBoundDate,
  )
}

export async function deleteExpiredBlueskyHandoffBatch(
  batchSize: number,
  options: { lowerBoundDate?: Date; now?: Date; query?: TransactionQuery } = {},
): Promise<number> {
  const cutoffDate = options.now ?? new Date()
  const completionDeletes = await deleteExpiredNonHandoffCompletions(
    cutoffDate,
    batchSize,
    options.lowerBoundDate,
    options.query,
  )
  if (completionDeletes === batchSize) return completionDeletes
  const authorizationDeletes = await deleteExpiredAuthorizations(
    ['handoff_ready'],
    cutoffDate,
    batchSize - completionDeletes,
    options.lowerBoundDate,
    options.query,
  )
  return completionDeletes + authorizationDeletes
}

async function deleteExpiredNonHandoffCompletions(
  cutoffDate: Date,
  batchSize: number,
  lowerBoundDate?: Date,
  transaction?: TransactionQuery,
): Promise<number> {
  if (transaction)
    return deleteExpiredNonHandoffCompletionsOn(transaction, cutoffDate, batchSize, lowerBoundDate)
  await using owned = await beginTransaction()
  const deleted = await deleteExpiredNonHandoffCompletionsOn(
    owned,
    cutoffDate,
    batchSize,
    lowerBoundDate,
  )
  await owned.commit()
  return deleted
}

async function deleteExpiredNonHandoffCompletionsOn(
  query: TransactionQuery,
  cutoffDate: Date,
  batchSize: number,
  lowerBoundDate?: Date,
): Promise<number> {
  const statement = sql`/* deleteExpiredNonHandoffCompletions */
    DELETE FROM bluesky_link_completions completion
    WHERE completion.account_link_authorization_id = ANY(ARRAY(
      SELECT completion.account_link_authorization_id
      FROM bluesky_link_completions completion
      JOIN bluesky_link_authorizations link_auth
        ON link_auth.id = completion.account_link_authorization_id
      WHERE completion.expires_at < ${cutoffDate}
  `
  if (lowerBoundDate !== undefined) {
    statement.append(sql` AND completion.expires_at >= ${lowerBoundDate}`)
  }
  statement.append(sql`
        AND link_auth.status <> 'handoff_ready'
      ORDER BY completion.expires_at, completion.account_link_authorization_id
      LIMIT ${batchSize}
      FOR UPDATE OF completion SKIP LOCKED
    ))`)
  const { rowCount } = await query(statement)
  return rowCount ?? 0
}

async function deleteExpiredAuthorizations(
  statuses: string[],
  cutoffDate: Date,
  batchSize: number,
  lowerBoundDate?: Date,
  transaction?: TransactionQuery,
): Promise<number> {
  await using owned = transaction ? undefined : await beginTransaction()
  const query = transaction ?? owned!
  const targets = await findExpiredAuthorizations(
    statuses,
    cutoffDate,
    batchSize,
    lowerBoundDate,
    query,
  )
  if (targets.length === 0) {
    if (owned) await owned.commit()
    return 0
  }
  await lockAuthorizationOwners(targets, query)
  const expiredAuthorizations = await expireExactAuthorizations(
    targets,
    statuses,
    cutoffDate,
    lowerBoundDate,
    query,
  )
  if (owned) await owned.commit()
  return expiredAuthorizations
}

async function findExpiredAuthorizations(
  statuses: string[],
  cutoffDate: Date,
  batchSize: number,
  lowerBoundDate: Date | undefined,
  query: TransactionQuery,
): Promise<ExpiredAuthorization[]> {
  const statement = sql`/* findExpiredBlueskyAuthorizations */
    SELECT id, user_id
    FROM bluesky_link_authorizations link_auth
    WHERE link_auth.status = ANY(${statuses}::bluesky_link_authorization_statuses[])
      AND (`
  statement.append(
    buildBlueskyAuthorizationExpiryPredicate('link_auth', cutoffDate, lowerBoundDate),
  )
  statement.append(sql`)
    ORDER BY link_auth.expires_at ASC, link_auth.id ASC
    LIMIT ${batchSize}`)
  const { rows } = await query<ExpiredAuthorization>(statement)
  return rows
}

async function lockAuthorizationOwners(
  targets: ExpiredAuthorization[],
  query: TransactionQuery,
): Promise<void> {
  const userIds = [...new Set(targets.map(target => target.user_id))].toSorted()
  await lockUsersForShare(query, userIds)
}

async function expireExactAuthorizations(
  targets: ExpiredAuthorization[],
  statuses: string[],
  cutoffDate: Date,
  lowerBoundDate: Date | undefined,
  query: TransactionQuery,
): Promise<number> {
  const authorizationIds = targets.map(target => target.id)
  await query(sql`/* expireBlueskyAuthorizations:lock */
    SELECT id FROM bluesky_link_authorizations
    WHERE id = ANY(${authorizationIds}::uuid[])
    ORDER BY id
    FOR UPDATE`)
  const updateStatement = sql`/* expireBlueskyAuthorizations:update */
    UPDATE bluesky_link_authorizations
    SET expired_at = clock_timestamp(), handle = NULL
    WHERE id = ANY(${authorizationIds}::uuid[])
      AND status = ANY(${statuses}::bluesky_link_authorization_statuses[])
      AND (`
  updateStatement.append(
    buildBlueskyAuthorizationExpiryPredicate(
      'bluesky_link_authorizations',
      cutoffDate,
      lowerBoundDate,
    ),
  )
  updateStatement.append(sql`)
    RETURNING id`)
  const { rows: expired } = await query<{ id: string }>(updateStatement)
  const expiredIds = expired.map(record => record.id)
  if (expiredIds.length > 0) {
    await query(sql`/* expireBlueskyAuthorizations:accounts */
      DELETE FROM bluesky_linked_accounts
      WHERE link_authorization_id = ANY(${expiredIds}::uuid[])
        AND user_id IS NULL`)
  }
  return expiredIds.length
}
