'use client'

import onError from '@/lib/on-error'
import { useEffectEvent, useEffect, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  PARTITION_ACTION_DESCRIPTIONS,
  PARTITION_ACTION_LABELS,
  type ClassifierPartitionRange,
  type RequestPartitionRange,
  type PartitionAction,
} from './postgresql-state'
import { useTranslations } from '@/lib/i18n/use-translations'
import { fetchPartitions } from '@/lib/api/client/psql'
import type { PartitionInfo, PartitionStatusResponseBody } from '@/types/api-responses'

const DROP_REASON_LABELS: Record<NonNullable<PartitionInfo['drop_refusal']>, string> = {
  'no-declared-retention': 'no minimum retention window is declared',
  'inside-retention': 'the partition is still inside its retention window',
  'legal-hold': 'rows are covered by an open legal hold',
  'in-flight': 'rows still have unfinished work',
  'check-pending': 'the backend will check this partition during cleanup',
}

export function PartitionConfirmDialog({
  confirmPartitionAction,
  pendingAction,
  pendingClassifierRange,
  pendingRequestRange,
  setPendingAction,
}: {
  confirmPartitionAction: () => void
  pendingAction: PartitionAction | null
  pendingClassifierRange: ClassifierPartitionRange | null
  pendingRequestRange: RequestPartitionRange | null
  setPendingAction: (action: PartitionAction | null) => void
}) {
  const t = useTranslations()
  const loadFailureMessage = useEffectEvent(() => t('shared.requestError.partitionStatus'))
  const [partitionStatus, setPartitionStatus] = useState<PartitionStatusResponseBody | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)

  useEffect(() => {
    if (pendingAction !== 'cleanupPartitions') return undefined
    let active = true
    void fetchPartitions()
      .then(status => {
        if (active) setPartitionStatus(status)
      })
      .catch((err: unknown) => {
        if (active)
          setStatusError(onError(err, { display: 'inline', fallback: loadFailureMessage() }))
      })
    return () => {
      active = false
    }
  }, [pendingAction])

  const selectedRange = pendingClassifierRange ?? pendingRequestRange
  const selectedSuffix = selectedRange
    ? `__r_${selectedRange.fromDate.replaceAll('-', '')}_${selectedRange.toDate.replaceAll('-', '')}`
    : null
  const refusals =
    partitionStatus?.tables.flatMap(table =>
      table.partitions.flatMap(partition =>
        partition.drop_refusal && (!selectedSuffix || partition.name.endsWith(selectedSuffix))
          ? [{ table: table.name, partition: partition.name, reason: partition.drop_refusal }]
          : [],
      ),
    ) ?? []
  return (
    <AlertDialog
      open={pendingAction !== null}
      onOpenChange={(open: boolean) => {
        if (!open) {
          setPartitionStatus(null)
          setStatusError(null)
          setPendingAction(null)
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {pendingClassifierRange
              ? pendingAction === 'createPartitions'
                ? t('extracted.postgresql.createClassifierRange')
                : t('extracted.postgresql.retireClassifierRange')
              : pendingRequestRange
                ? pendingAction === 'createPartitions'
                  ? t('extracted.postgresql.createExportRange')
                  : t('extracted.postgresql.retireExportRange')
                : pendingAction
                  ? PARTITION_ACTION_LABELS[pendingAction]
                  : ''}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {pendingClassifierRange
              ? t(
                  pendingAction === 'createPartitions'
                    ? 'extracted.postgresql.confirmCreateClassifierRange'
                    : 'extracted.postgresql.confirmRetireClassifierRange',
                  {
                    fromDate: pendingClassifierRange.fromDate,
                    toDate: pendingClassifierRange.toDate,
                  },
                )
              : pendingRequestRange
                ? t(
                    pendingAction === 'createPartitions'
                      ? 'extracted.postgresql.confirmCreateExportRange'
                      : 'extracted.postgresql.confirmRetireExportRange',
                    { fromDate: pendingRequestRange.fromDate, toDate: pendingRequestRange.toDate },
                  )
                : pendingAction
                  ? PARTITION_ACTION_DESCRIPTIONS[pendingAction]
                  : ''}
          </AlertDialogDescription>
          {pendingAction === 'cleanupPartitions' && statusError && (
            <p role='alert'>Partition status unavailable: {statusError}</p>
          )}
          {pendingAction === 'cleanupPartitions' && !partitionStatus && !statusError && (
            <p>Checking partition eligibility…</p>
          )}
          {pendingAction === 'cleanupPartitions' && refusals.length > 0 && (
            <div className='max-h-48 overflow-y-auto text-sm'>
              <p>Partition eligibility notes</p>
              <ul className='list-disc pl-5'>
                {refusals.map(item => (
                  <li key={item.partition}>
                    <code>
                      {item.table}.{item.partition}
                    </code>{' '}
                    {item.table === 'ai_usage_records' && item.reason === 'in-flight'
                      ? 'Replay keys protect some rows. Only scheduled cleanup can rebuild this month around them.'
                      : DROP_REASON_LABELS[item.reason]}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {t('extracted.postgresql.partitionConfirmDialog.cancel_19766ed6')}
          </AlertDialogCancel>
          <AlertDialogAction
            data-pw='partition-confirm-dialog-confirm'
            disabled={pendingAction === 'cleanupPartitions' && !partitionStatus}
            onClick={confirmPartitionAction}
          >
            {t('extracted.postgresql.partitionConfirmDialog.confirm_eebdd24a')}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
