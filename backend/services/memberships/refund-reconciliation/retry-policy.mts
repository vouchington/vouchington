import { scheduleRefundReconciliationRetry } from './ledger.mts'
import { alertStuckRefundReconciliation } from './stuck-alert.mts'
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
