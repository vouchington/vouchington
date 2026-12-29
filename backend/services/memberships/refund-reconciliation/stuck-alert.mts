import { getMembershipWorkLimit } from '../work-limits.mts'
import type { RefundReconciliationLease } from './types.mts'

/**
 * Raises a CloudWatch metric, in Embedded Metric Format, for a refund that has failed more than the
 * configured number of attempts. It repeats on every later failure (about every 21 hours once the
 * backoff reaches its cap) until the refund succeeds or an administrator closes the operation.
 */
export function alertStuckRefundReconciliation(
  lease: Pick<RefundReconciliationLease, 'id' | 'attemptOrdinal'>,
  failureMessage: string,
): void {
  if (lease.attemptOrdinal <= getMembershipWorkLimit('refund_reconciliation_alert_attempts')) return
  emitStuckRefundAlert(lease, failureMessage)
}

export function emitStuckRefundAlert(
  lease: Pick<RefundReconciliationLease, 'id' | 'attemptOrdinal'>,
  failureMessage: string,
): void {
  process.stdout.write(
    `${JSON.stringify({
      _aws: {
        Timestamp: Date.now(),
        CloudWatchMetrics: [
          {
            Namespace: 'Voucha/Memberships',
            Dimensions: [[]],
            Metrics: [{ Name: 'StuckAdministratorRefunds', Unit: 'Count' }],
          },
        ],
      },
      StuckAdministratorRefunds: 1,
      membership_operation_id: lease.id,
      attempts: lease.attemptOrdinal,
      failure_message: failureMessage,
    })}\n`,
  )
}
