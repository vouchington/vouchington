import { beginTransaction } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { scheduleRefundReconciliationRetry } from './ledger.mts'
import { alertStuckRefundReconciliation, emitStuckRefundAlert } from './stuck-alert.mts'
import type { RefundReconciliationLease } from './types.mts'

export async function handleRefundProviderOutcome(
  lease: RefundReconciliationLease,
  message: string,
): Promise<boolean> {
  const multiplier = 2 ** Math.min(Math.max(lease.attemptOrdinal - 1, 0), 8)
  const delayMs = Math.min(5 * 60 * 1000 * multiplier, 24 * 60 * 60 * 1000)
  const scheduled = await scheduleRefundReconciliationRetry(
    lease,
    new Date(Date.now() + delayMs),
    message,
  )
  if (scheduled) alertStuckRefundReconciliation(lease, message)
  return scheduled
}

export async function stopRefundReconciliation(
  lease: RefundReconciliationLease,
  attemptId: string,
  code: 'charge_already_refunded' | 'amount_too_large',
  confirmed: boolean,
): Promise<void> {
  await using transaction = await beginTransaction()
  // Keep the work item for administrator close, outside every finite dispatch window.
  const message = `Stripe refund rejected: ${code}`
  if (!(await scheduleRefundReconciliationRetry(lease, 'infinity', message, transaction))) return
  // A replay cannot disprove an earlier unknown execution. Keep that slot reserved.
  if (confirmed)
    await transaction(sql`/* stopRefundReconciliation */
    UPDATE membership_refund_operation_attempts
    SET rejected_at = clock_timestamp(), rejection_reason = 'invalid_parameters'
    WHERE id = ${attemptId} AND membership_operation_id = ${lease.id}
      AND provider_refund_id IS NULL AND rejected_at IS NULL AND outcome_unknown_at IS NULL`)
  await transaction.commit()
  emitStuckRefundAlert(lease, message)
}
