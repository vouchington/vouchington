import { createHash } from 'node:crypto'
import { enqueueDataRetentionCleanupContinuation } from '@queues/psql/enqueues'
import {
  PAYMENT_LEDGER_RETENTION_FAMILIES,
  type PaymentLedgerRetentionFamily,
  type PsqlRetentionJobData,
} from '@queues/psql/types'
import { runDataRetentionCleanup, type DataRetentionCleanupOptions } from '@services/data-retention'
import type { HistoryKind } from '@services/data-retention/cleanup-histories-candidates'
import {
  isMonthlyHistoryKind,
  MONTHLY_HISTORY_KINDS,
} from '@services/data-retention/cleanup-history-cutoffs'
import { getDataRetentionLimits } from '@services/data-retention/config'

const BINDING_HISTORY_KIND = 'membership_lineage_bindings' satisfies HistoryKind

/** Monthly long-window sweeps chain only unfinished history and payment ledger families. */
export async function processMonthlyDataRetention(
  data: PsqlRetentionJobData,
  jobId: string | undefined,
  retentionOptions?: DataRetentionCleanupOptions,
) {
  const continuation = data.continuation?.monthlyRetention
  const requestedHistoryKinds = continuation
    ? continuation.historyKinds.filter((kind): kind is HistoryKind =>
        isMonthlyHistoryKind(kind as HistoryKind),
      )
    : retentionOptions?.families !== undefined && !retentionOptions.families.includes('histories')
      ? []
      : (retentionOptions?.histories?.kinds ?? MONTHLY_HISTORY_KINDS).filter(isMonthlyHistoryKind)
  const requestedLedgerFamilies: readonly PaymentLedgerRetentionFamily[] = continuation
    ? continuation.paymentLedgerFamilies
    : retentionOptions?.families !== undefined &&
        !retentionOptions.families.includes('paymentLedgers')
      ? []
      : (retentionOptions?.paymentLedgers?.families ?? PAYMENT_LEDGER_RETENTION_FAMILIES)
  const families = [
    ...(requestedHistoryKinds.length > 0 ? (['histories'] as const) : []),
    ...(requestedLedgerFamilies.length > 0 ? (['paymentLedgers'] as const) : []),
  ]
  const result = await runDataRetentionCleanup(getDataRetentionLimits(), {
    ...retentionOptions,
    cadence: 'monthly',
    families,
    histories: {
      ...retentionOptions?.histories,
      kinds: requestedHistoryKinds,
    },
    paymentLedgers: {
      ...retentionOptions?.paymentLedgers,
      families: requestedLedgerFamilies,
    },
  })
  const pendingLedgerFamilies = requestedLedgerFamilies.filter(family => {
    if (result.paymentLedgers.some(page => page.family === family && page.hasMore)) return true
    return (
      family === 'membership_reversal_case' &&
      result.paymentLedgers.some(page => page.family === 'membership_operation' && page.hasMore)
    )
  })
  const ledgersHaveMore = pendingLedgerFamilies.length > 0
  const pendingHistoryKinds = requestedHistoryKinds.filter(kind =>
    kind === BINDING_HISTORY_KIND
      ? ledgersHaveMore ||
        result.histories.membership_refund_attributions.hasMore ||
        result.histories[kind].hasMore
      : result.histories[kind].hasMore,
  )
  if (pendingHistoryKinds.length > 0 || pendingLedgerFamilies.length > 0) {
    if (!jobId) throw new Error('Monthly data retention continuation needs the current job ID')
    await enqueueDataRetentionCleanupContinuation({
      runId: data.continuation?.runId ?? createHash('sha256').update(jobId).digest('hex'),
      step: (data.continuation?.step ?? 0) + 1,
      activeClassifierSweeps: [],
      activeMembershipFamilies: [],
      activePostModerationKinds: [],
      monthlyRetention: {
        historyKinds: pendingHistoryKinds,
        paymentLedgerFamilies: pendingLedgerFamilies,
      },
    })
  }
  return result
}
