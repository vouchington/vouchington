'use client'
import { PartitionSummary } from './partition-summary'
import type { PartitionStatusResponseBody } from '@/types/api-responses'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  PARTITION_ACTION_LABELS,
  PARTITION_ACTION_TOOLTIPS,
  type ClassifierPartitionRange,
  type RequestPartitionRange,
  type PartitionAction,
  type PsqlAction,
} from './postgresql-state'
import { PsqlActionButton } from './postgresql-action-button'
import { useTranslations } from '@/lib/i18n/use-translations'

export function PostgreSQLActionsCard({
  partitions,
  actionLoading,
  onAction,
  setPendingAction,
  setPendingClassifierAction,
  setPendingRequestAction,
}: {
  partitions: PartitionStatusResponseBody | null
  actionLoading: Record<string, boolean>
  onAction: (
    action: PsqlAction,
    options?: { firstSplit: 'classifier' | 'user-data-request' },
  ) => void
  setPendingAction: (action: PartitionAction) => void
  setPendingClassifierAction: (action: PartitionAction, range: ClassifierPartitionRange) => void
  setPendingRequestAction: (action: PartitionAction, range: RequestPartitionRange) => void
}) {
  const t = useTranslations()
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [maxDefaultRows, setMaxDefaultRows] = useState(5000)
  const validRange =
    fromDate !== '' &&
    toDate !== '' &&
    fromDate < toDate &&
    Number.isSafeInteger(maxDefaultRows) &&
    maxDefaultRows >= 1 &&
    maxDefaultRows <= 5000
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('extracted.postgresql.postgresqlActionsCard.actions_ff8059dc')}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className='flex gap-3 flex-wrap'>
          <PsqlActionButton
            action='runMigrations'
            label='Run Migrations'
            loading={!!actionLoading.runMigrations}
            onAction={onAction}
            dataPw='postgresql-run-migrations'
          />
          <PsqlActionButton
            action='runViews'
            label='Run Views'
            loading={!!actionLoading.runViews}
            onAction={onAction}
            variant='outline'
            dataPw='postgresql-run-views'
          />
          <PsqlActionButton
            action='runConfigDriven'
            label='Run Config-Driven'
            loading={!!actionLoading.runConfigDriven}
            onAction={onAction}
            variant='outline'
            dataPw='postgresql-run-config-driven'
          />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                data-pw='postgresql-partition-create'
                variant='outline'
                loading={actionLoading.createPartitions}
                disabled={actionLoading.createPartitions}
                onClick={() => setPendingAction('createPartitions')}
              >
                {actionLoading.createPartitions
                  ? 'Running...'
                  : PARTITION_ACTION_LABELS.createPartitions}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{PARTITION_ACTION_TOOLTIPS.createPartitions}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                data-pw='postgresql-partition-cleanup'
                variant='outline'
                loading={actionLoading.cleanupPartitions}
                disabled={actionLoading.cleanupPartitions}
                onClick={() => setPendingAction('cleanupPartitions')}
              >
                {actionLoading.cleanupPartitions
                  ? 'Running...'
                  : PARTITION_ACTION_LABELS.cleanupPartitions}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{PARTITION_ACTION_TOOLTIPS.cleanupPartitions}</TooltipContent>
          </Tooltip>
        </div>
        <div className='mt-6 space-y-3'>
          <p className='text-sm'>{t('extracted.postgresql.classifierRangeHelp')}</p>
          <div className='flex flex-wrap gap-3'>
            <div>
              <Label htmlFor='classifier-partition-from'>
                {t('extracted.postgresql.fromInclusiveUtc')}
              </Label>
              <Input
                id='classifier-partition-from'
                type='date'
                value={fromDate}
                onChange={event => setFromDate(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor='classifier-partition-to'>
                {t('extracted.postgresql.toExclusiveUtc')}
              </Label>
              <Input
                id='classifier-partition-to'
                type='date'
                value={toDate}
                onChange={event => setToDate(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor='classifier-partition-row-budget'>
                {t('extracted.postgresql.maxDefaultRows')}
              </Label>
              <Input
                id='classifier-partition-row-budget'
                type='number'
                min={1}
                max={5000}
                value={maxDefaultRows}
                onChange={event => setMaxDefaultRows(Number(event.target.value))}
              />
            </div>
          </div>
          <div className='flex flex-wrap gap-3'>
            <Button
              variant='outline'
              disabled={!validRange || actionLoading.cleanupPartitions}
              onClick={() => setPendingClassifierAction('cleanupPartitions', { fromDate, toDate })}
            >
              {t('extracted.postgresql.retireClassifierRange')}
            </Button>
          </div>
          <p className='text-sm'>{t('extracted.postgresql.exportRangeHelp')}</p>
          <div className='flex flex-wrap gap-3'>
            <Button
              variant='outline'
              disabled={!validRange || actionLoading.cleanupPartitions}
              onClick={() => setPendingRequestAction('cleanupPartitions', { fromDate, toDate })}
            >
              {t('extracted.postgresql.retireExportRange')}
            </Button>
          </div>
          {partitions && (
            <PartitionSummary
              tables={partitions.tables}
              onFirstSplit={family => onAction('createPartitions', { firstSplit: family })}
              creating={Boolean(actionLoading.createPartitions)}
              disabled={!validRange || Boolean(actionLoading.createPartitions)}
              onSplit={operator => {
                const choose =
                  operator === 'classifier' ? setPendingClassifierAction : setPendingRequestAction
                choose('createPartitions', { fromDate, toDate, maxDefaultRows })
              }}
            />
          )}
        </div>
      </CardContent>
    </Card>
  )
}
