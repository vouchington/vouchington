import { readFileSync } from 'node:fs'
import {
  getRetainedUnarmedOAuthExchangeClaims,
  type RetainedOAuthExchangeClaim,
} from './authorization-exchange-recovery-ownership.mts'
import { beginTransaction, write } from '@data-stores/psql'
import { observeSharedDbScope } from '@data-stores/psql/shared-db-scope-observer'
import { sharedDbIdsScope } from '@vouchington/postgres/query-telemetry'
import {
  MAX_EXCHANGE_ATTEMPTS,
  STALE_EXCHANGE_CLAIM_SECONDS,
  X_MAX_QUEUE_DELAY_SECONDS,
} from './authorization-exchange-state.mts'
import { getOAuthAuthorizationExchangeWorkLimit } from './work-limits.mts'

const recoverableAuthorizationIdsSql = readFileSync(
  new URL('./recoverable-authorization-ids.sql', import.meta.url),
  'utf8',
)
const deleteExpiredAuthorizationBatchSql = readFileSync(
  new URL('./delete-expired-authorization-batch.sql', import.meta.url),
  'utf8',
)

/**
 * Keep the terminal OR on the same ID-keyed row here and in the recovery write.
 * Splitting the provider checks across aliases made PostgreSQL probe attempt history twice.
 */
const recoverableOAuthAuthorizationPageSql = readFileSync(
  new URL('./authorization-exchange-recovery-page.sql', import.meta.url),
  'utf8',
)

export async function getRecoverableOAuthAuthorizationIds(
  limit = getOAuthAuthorizationExchangeWorkLimit('authorization_exchange_recovery_batch_size'),
  authorizationIds?: readonly string[],
  retainedClaim?: RetainedOAuthExchangeClaim,
): Promise<{ ids: string[]; hasMore: boolean }> {
  if (authorizationIds?.length === 0) return { ids: [], hasMore: false }
  const batchSize = Math.min(
    limit,
    getOAuthAuthorizationExchangeWorkLimit('authorization_exchange_recovery_batch_size'),
  )
  observeSharedDbScope('getRecoverableOAuthAuthorizationIds', sharedDbIdsScope(authorizationIds))
  const idScope = authorizationIds ? [...authorizationIds] : null
  // Relies on PostgreSQL's default READ COMMITTED isolation so each statement sees fresh committed state.
  await using transaction = await beginTransaction()
  const parameters = [
    batchSize,
    STALE_EXCHANGE_CLAIM_SECONDS,
    MAX_EXCHANGE_ATTEMPTS,
    X_MAX_QUEUE_DELAY_SECONDS,
    idScope,
  ]
  const page = await transaction<{ id: string; exchange_claim_id: string | null }>(
    recoverableOAuthAuthorizationPageSql,
    parameters,
  )
  const candidateIds = page.rows.map(row => row.id)
  if (candidateIds.length === 0) {
    await transaction.commit()
    return { ids: [], hasMore: false }
  }
  const retainedClaims = await getRetainedUnarmedOAuthExchangeClaims(
    transaction,
    candidateIds,
    STALE_EXCHANGE_CLAIM_SECONDS,
    retainedClaim,
  )
  const { rows } = await transaction(recoverableAuthorizationIdsSql, [
    batchSize,
    STALE_EXCHANGE_CLAIM_SECONDS,
    MAX_EXCHANGE_ATTEMPTS,
    X_MAX_QUEUE_DELAY_SECONDS,
    candidateIds,
    page.rows.map(row => row.exchange_claim_id),
    retainedClaims.map(receipt => receipt.id),
    retainedClaims.map(receipt => receipt.claimId),
  ])
  await transaction.commit()
  return {
    ids: rows.map(row => String(row.id)),
    // A full terminal bucket can produce no ids because it was terminalized. The next scheduled
    // dispatcher run resumes from the durable recovery predicate in either case.
    hasMore: candidateIds.length >= batchSize,
  }
}

export async function deleteExpiredOAuthAuthorizationBatch(
  limit: number,
  options: { authorizationIds?: readonly string[] } = {},
): Promise<number> {
  if (options.authorizationIds?.length === 0) return 0
  observeSharedDbScope(
    'deleteExpiredOAuthAuthorizationBatch',
    sharedDbIdsScope(options.authorizationIds),
  )
  const idScope = options.authorizationIds ? [...options.authorizationIds] : null
  const { rowCount } = await write(deleteExpiredAuthorizationBatchSql, [limit, idScope])
  return rowCount ?? 0
}
