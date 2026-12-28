import { beginTransaction, read, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { claimMembershipOperationExecutionWork } from '../../services/memberships/operation-execution-work.mts'
import type { RefundReconciliationLease } from '../../services/memberships/refund-reconciliation/types.mts'

import { isEligibleSoftDeletedUserForFinalPurge } from '../../services/data-retention/final-purge-eligibility.mts'

export async function recordExpiredRefundAttemptForTest(
  lease: Pick<RefundReconciliationLease, 'id' | 'leaseToken' | 'attemptOrdinal'>,
): Promise<string> {
  const { rows } = await write<{ id: string }>(sql`/* recordExpiredRefundAttemptForTest */
    INSERT INTO membership_refund_operation_attempts (
      id, membership_operation_id, membership_provider_context_id, attempt_ordinal,
      provider_idempotency_key, amount_minor_units, currency_code
    ) SELECT uuidv7(INTERVAL '-24 hours'), operation.id, operation.membership_provider_context_id,
      operation.reconciliation_attempt_ordinal,
      ${`voucha-membership-refund-reconciliation:${lease.id}:${lease.attemptOrdinal}`},
      operation.remaining_refundable_minor_units, operation.currency_code
    FROM membership_operations operation
    JOIN membership_operation_execution_work_items work ON work.membership_operation_id = operation.id
    WHERE operation.id = ${lease.id} AND work.lease_token = ${lease.leaseToken}
      AND operation.reconciliation_attempt_ordinal = ${lease.attemptOrdinal}
    RETURNING id`)
  if (!rows[0]) throw new Error('Expected a claimed refund operation for an expired attempt')
  return rows[0].id
}

export async function getRefundOperationLeaseTokenForTest(operationId: string): Promise<string> {
  const { rows } = await read<{ leaseToken: string }>(sql`/* getRefundMetadataScanLease */
    SELECT lease_token AS "leaseToken" FROM membership_operation_execution_work_items WHERE membership_operation_id = ${operationId}`)
  return rows[0]!.leaseToken
}

export async function getRefundOperationRetryStateForTest(operationId: string) {
  const { rows } = await read<{
    due: boolean | null
    failed: boolean
    leased: boolean
  }>(sql`/* administratorProviderExceptionRetry */
    SELECT CASE WHEN isfinite(work.available_at) THEN work.available_at > CURRENT_TIMESTAMP END AS due, operation.failed_at IS NOT NULL AS failed,
      work.lease_token IS NOT NULL AS leased FROM membership_operations operation
      JOIN membership_operation_execution_work_items work ON work.membership_operation_id = operation.id
      WHERE operation.id = ${operationId}`)
  return rows[0]
}

export async function getMembershipRefundEventFixtureForTest(membershipId: string) {
  const { rows } = await read<{
    membershipSourceId: string
    userId: string
  }>(sql`/* getKnownPendingRefundEventFixture */
    SELECT membership.membership_source_id AS "membershipSourceId", membership.user_id AS "userId"
    FROM memberships membership WHERE membership.id = ${membershipId}`)
  return rows[0]!
}

export async function getRefundReceiptCountForTest(operationId: string): Promise<number> {
  const { rows } = await read<{ count: string }>(sql`/* administratorRefundReceiptCount */
    SELECT COUNT(*)::TEXT AS count FROM membership_refunds WHERE membership_operation_id = ${operationId}`)
  return Number(rows[0]?.count)
}

export async function getRefundCancellationConvergenceForTest(
  operationId: string,
  membershipId: string,
) {
  const { rows } = await read<{
    auditCount: string
    completed: boolean
    receiptCount: string
    revokedAccess: boolean
    status: string
  }>(sql`/* administratorRefundCancellationConvergence */
    SELECT operation.completed_at IS NOT NULL AS completed, COALESCE(receipt.has_revoked_access, FALSE) AS "revokedAccess",
      CASE WHEN membership.cancelled_at IS NULL THEN 'active' ELSE 'cancelled' END AS status,
      (SELECT COUNT(*)::TEXT FROM membership_refunds WHERE membership_operation_id = operation.id) AS "receiptCount",
      (SELECT COUNT(*)::TEXT FROM membership_changes WHERE membership_id = ${membershipId} AND change_type = 'refund') AS "auditCount"
    FROM membership_operations operation INNER JOIN memberships membership ON membership.id = ${membershipId}
    LEFT JOIN membership_refunds receipt ON receipt.membership_operation_id = operation.id WHERE operation.id = ${operationId}`)
  return rows[0]
}

export async function makeRefundOperationDueForTest(operationId: string): Promise<void> {
  await write(sql`/* makeAdministratorRefundOperationDue */ UPDATE membership_operation_execution_work_items
    SET available_at = clock_timestamp() WHERE membership_operation_id = ${operationId}`)
}

export async function cleanupRefundReconciliationOperationsForTest(
  operationIds: readonly string[],
): Promise<void> {
  if (operationIds.length === 0) return

  await using transaction = await beginTransaction()
  for (const operationId of operationIds) {
    await transaction(sql`/* expireOwnedRefundReconciliationDispatcherTestLease */
      UPDATE membership_operation_execution_work_items
      SET leased_at = clock_timestamp() - INTERVAL '2 seconds',
        lease_expires_at = clock_timestamp() - INTERVAL '1 second'
      WHERE membership_operation_id = ${operationId} AND lease_token IS NOT NULL`)
    const token = await claimMembershipOperationExecutionWork(operationId, transaction, true)
    if (!token) continue
    await transaction(sql`/* completeRefundReconciliationDispatcherTestCleanup */
      UPDATE membership_operations operation SET completed_at = clock_timestamp(), failed_at = NULL, failure_message = NULL
      WHERE operation.id = ${operationId} AND operation.completed_at IS NULL
        AND EXISTS (SELECT 1 FROM membership_operation_execution_work_items work
          WHERE work.membership_operation_id = operation.id AND work.lease_token = ${token})`)
  }
  await transaction.commit()
}

export async function prioritizeRefundReconciliationOperationsForTest(
  operationIds: readonly string[],
): Promise<void> {
  if (operationIds.length === 0) return
  const { rowCount } = await write(sql`/* prioritizeRefundReconciliationOperationsForTest */
    WITH earliest AS (
      SELECT available_at FROM membership_operation_execution_work_items
      ORDER BY available_at LIMIT 1
    ), owned AS (
      SELECT id, ordinal FROM unnest(${operationIds}::uuid[]) WITH ORDINALITY AS selected(id, ordinal)
    )
    UPDATE membership_operation_execution_work_items work
    SET available_at = earliest.available_at - (${operationIds.length} + 1 - owned.ordinal) * INTERVAL '1 second'
    FROM earliest, owned
    WHERE work.membership_operation_id = owned.id AND earliest.available_at <> '-infinity'::timestamptz`)
  if (rowCount !== operationIds.length)
    throw new Error('Unable to reserve due order for owned refund reconciliation operations')
}

export async function withLockedRefundOperationForTest<T>(
  operationId: string,
  run: () => Promise<T>,
): Promise<T> {
  await using transaction = await beginTransaction()
  await transaction(sql`/* lockRefundReconciliationForSkipLockedTest */
    SELECT id FROM membership_operations WHERE id = ${operationId} FOR UPDATE`)
  return await run()
}

export async function ageRefundReconciliationLeaseForTest(operationId: string): Promise<void> {
  await write(sql`/* ageRefundReconciliationLease */ UPDATE membership_operation_execution_work_items
    SET leased_at = clock_timestamp() - INTERVAL '6 minutes', lease_expires_at = clock_timestamp() - INTERVAL '1 minute'
    WHERE membership_operation_id = ${operationId}`)
}

export async function getRefundAttemptSnapshotForTest(attemptId: string) {
  const { rows } = await read<{
    amountMinorUnits: string
    providerIdempotencyKey: string
    providerRequestOriginalAttemptId: string | null
    rejectedAt: Date | null
  }>(sql`/* getRefundAttemptSnapshotForTest */
    SELECT amount_minor_units::text AS "amountMinorUnits", provider_idempotency_key AS "providerIdempotencyKey",
      provider_request_original_attempt_id AS "providerRequestOriginalAttemptId", rejected_at AS "rejectedAt"
    FROM membership_refund_operation_attempts WHERE id = ${attemptId}`)
  return rows[0]
}

export async function isFinalPurgeEligibleForTest(userId: string, cutoffDate: Date) {
  await using transaction = await beginTransaction()
  return await isEligibleSoftDeletedUserForFinalPurge(transaction, userId, cutoffDate)
}
