import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { mapLease, type ReconciliationLeaseRow } from './ledger-mappers.mts'
import type { RefundReconciliationDispatch, RefundReconciliationLease } from './types.mts'

export type ClaimedRefundReconciliationLease = RefundReconciliationLease & {
  /**
   * True while more than `ms` of the lease is left. An administrator can close the operation only
   * after it runs out.
   */
  hasLeaseTimeLeft: (ms: number) => boolean
}

/**
 * Reads the active primary-backed lease once, when a run starts. Check `hasLeaseTimeLeft` before
 * each provider side effect.
 */
export async function getClaimedRefundReconciliationLease(
  dispatch: RefundReconciliationDispatch,
): Promise<ClaimedRefundReconciliationLease | null> {
  const readAt = performance.now()
  const { rows } = await write(sql`/* getClaimedRefundReconciliationLease */
    SELECT operation.id, work.lease_token AS "leaseToken", reconciliation_attempt_ordinal AS "attemptOrdinal",
      context.provider, context.environment AS "providerEnvironment", context.application_id AS "providerApplicationId",
      provider_refund_id AS "providerRefundId", remaining_refundable_minor_units::TEXT AS "amountMinorUnits",
      currency_code AS currency,
      (EXTRACT(EPOCH FROM work.lease_expires_at - clock_timestamp()) * 1000)::float8 AS "remainingMs"
    FROM membership_operations operation
    JOIN membership_provider_contexts context ON context.id = operation.membership_provider_context_id
    JOIN membership_operation_execution_work_items work ON work.membership_operation_id = operation.id
    WHERE operation.id = ${dispatch.id} AND completed_at IS NULL
      AND work.lease_token = ${dispatch.leaseToken} AND work.lease_expires_at > clock_timestamp()
  `)
  const row = rows[0] as (ReconciliationLeaseRow & { remainingMs: number }) | undefined
  if (!row) return null
  // Measured from before the read, so this never reports time the database no longer grants.
  const deadline = readAt + row.remainingMs
  return { ...mapLease(row), hasLeaseTimeLeft: ms => performance.now() + ms < deadline }
}
