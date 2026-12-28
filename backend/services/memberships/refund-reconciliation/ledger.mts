import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
export { recordRefundReconciliationAttempt } from '../refund-issuance.mts'
import {
  mapAttempt,
  mapLease,
  type ReconciliationAttemptRow,
  type ReconciliationLeaseRow,
} from './ledger-mappers.mts'
import type { RefundReconciliationAttempt, RefundReconciliationLease } from './types.mts'

import { claimMembershipOperationExecutionWork } from '../operation-execution-work.mts'

class RefundReconciliationInProgressError extends Error {
  override readonly name: string = 'RefundReconciliationInProgressError'

  constructor(operationId: string) {
    super(`Refund reconciliation ${operationId} is already leased`)
  }
}

export async function leaseDueRefundReconciliation(
  operationId: string,
  query?: QueryExecutor,
): Promise<RefundReconciliationLease | null> {
  if (!query) {
    await using transaction = await beginTransaction()
    const lease = await leaseDueRefundReconciliation(operationId, transaction)
    await transaction.commit()
    return lease
  }
  const leaseToken = await claimMembershipOperationExecutionWork(operationId, query, true)
  if (!leaseToken) return null
  const { rows } = await query(sql`/* leaseDueRefundReconciliation */
    SELECT operation.id, work.lease_token AS "leaseToken",
      reconciliation_attempt_ordinal AS "attemptOrdinal",
      context.provider, context.environment AS "providerEnvironment", context.application_id AS "providerApplicationId",
      provider_refund_id AS "providerRefundId",
      remaining_refundable_minor_units::TEXT AS "amountMinorUnits", currency_code AS currency
    FROM membership_operations operation
    JOIN membership_provider_contexts context ON context.id = operation.membership_provider_context_id
    JOIN membership_operation_execution_work_items work ON work.membership_operation_id = operation.id
    WHERE operation.id = ${operationId} AND work.lease_token = ${leaseToken}
  `)
  const row = rows[0] as ReconciliationLeaseRow | undefined
  return row ? mapLease(row) : null
}

export async function getLatestRefundReconciliationAttempt(
  operationId: string,
): Promise<RefundReconciliationAttempt | null> {
  const { rows } = await write(sql`/* getLatestRefundReconciliationAttempt */
    SELECT id, provider_request_original_attempt_id AS "providerRequestOriginalAttemptId", rejected_at AS "rejectedAt", membership_operation_id AS "membershipOperationId",
      attempt_ordinal AS "attemptOrdinal", provider_idempotency_key AS "providerIdempotencyKey",
      provider_refund_id AS "providerRefundId", amount_minor_units::TEXT AS "amountMinorUnits",
      currency_code AS currency
    FROM membership_refund_operation_attempts
    WHERE membership_operation_id = ${operationId}
    ORDER BY attempt_ordinal DESC
    LIMIT 1
  `)
  const row = rows[0] as ReconciliationAttemptRow | undefined
  return row ? mapAttempt(row) : null
}

export async function enrichRefundReconciliationAttemptProviderRefund(
  attemptId: string,
  providerRefundId: string,
): Promise<RefundReconciliationAttempt> {
  const { rows } = await write(sql`/* enrichRefundReconciliationAttemptProviderRefund */
    UPDATE membership_refund_operation_attempts
    SET provider_refund_id = ${providerRefundId}
    WHERE id = ${attemptId} AND provider_refund_id IS NULL AND rejected_at IS NULL
    RETURNING id, provider_request_original_attempt_id AS "providerRequestOriginalAttemptId", rejected_at AS "rejectedAt", membership_operation_id AS "membershipOperationId",
      attempt_ordinal AS "attemptOrdinal", provider_idempotency_key AS "providerIdempotencyKey",
      provider_refund_id AS "providerRefundId", amount_minor_units::TEXT AS "amountMinorUnits",
      currency_code AS currency
  `)
  const row = rows[0] as ReconciliationAttemptRow | undefined
  if (!row) throw new Error(`Refund reconciliation attempt ${attemptId} cannot be enriched`)
  return mapAttempt(row)
}

export async function scheduleRefundReconciliationRetry(
  lease: Pick<RefundReconciliationLease, 'id' | 'leaseToken'>,
  dueAt: Date | 'infinity',
  failureMessage: string,
  query: QueryExecutor = write,
): Promise<boolean> {
  // lock-reason: prevents: refund retry scheduling locking work before a competing completion removes it; writer: completeRefundReconciliation
  const { rows } = await query(sql`/* scheduleRefundReconciliationRetry */
    WITH candidate AS (
      SELECT id FROM membership_operations WHERE id = ${lease.id} AND completed_at IS NULL FOR UPDATE
    ), scheduled AS (
      UPDATE membership_operation_execution_work_items work SET available_at = ${dueAt}
      FROM candidate
      WHERE work.membership_operation_id = candidate.id AND work.lease_token = ${lease.leaseToken}
        AND work.lease_expires_at > clock_timestamp()
      RETURNING work.membership_operation_id
    )
    UPDATE membership_operations operation
    SET failed_at = clock_timestamp(), failure_message = ${failureMessage}
    FROM scheduled WHERE operation.id = scheduled.membership_operation_id
    RETURNING operation.id
  `)
  if (rows.length > 0) return true
  await assertRefundOperationCompleted(lease.id, query)
  return false
}

/**
 * A guarded write that changed nothing is harmless once the operation is complete, for example when
 * an administrator closed it after this attempt's lease expired. Otherwise this lease was lost or
 * expired.
 */
async function assertRefundOperationCompleted(
  operationId: string,
  query: QueryExecutor = write,
): Promise<void> {
  const { rows } = await query(sql`/* assertRefundOperationCompleted */
    SELECT id FROM membership_operations WHERE id = ${operationId} AND completed_at IS NOT NULL
  `)
  if (rows.length === 0) throw new RefundReconciliationInProgressError(operationId)
}

export async function completeRefundReconciliation(
  lease: Pick<RefundReconciliationLease, 'id' | 'leaseToken'>,
  query?: QueryExecutor,
): Promise<void> {
  const run = query ?? write
  const { rows } = await run(sql`/* completeRefundReconciliation */
    UPDATE membership_operations
    SET completed_at = clock_timestamp(), failed_at = NULL, failure_message = NULL
    WHERE id = ${lease.id} AND completed_at IS NULL
      AND EXISTS (
        SELECT 1 FROM membership_operation_execution_work_items work
        WHERE work.membership_operation_id = membership_operations.id
          AND work.lease_token = ${lease.leaseToken} AND work.lease_expires_at > clock_timestamp()
      )
    RETURNING id
  `)
  if (rows.length === 0) await assertRefundOperationCompleted(lease.id, run)
}
