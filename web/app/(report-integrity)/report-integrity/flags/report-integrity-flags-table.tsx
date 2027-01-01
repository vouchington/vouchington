'use client'

import { TableScrollRegion } from '@/components/ui/table-scroll-region'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { useActionFocus } from '@vouchington/react-focus'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ReportIntegrityFlagRow } from './report-integrity-flag-row'

import type { ReportIntegrityFlagsTableProps } from './report-integrity-flags-table-props'
export type { ReportIntegrityFlagsTableProps } from './report-integrity-flags-table-props'

export function ReportIntegrityFlagsTable(props: ReportIntegrityFlagsTableProps) {
  const t = useTranslations()
  const { listFocus, runAction } = useActionFocus({ fallbackAction: 'reconcile' })
  return (
    <div ref={listFocus}>
      <InfiniteScroll
        hasNextPage={!props.isPending && props.hasNextPage}
        endCursor={props.endCursor}
        onLoadMore={props.handleLoadMore}
        loadingMore={props.loadingMore}
        fetchError={props.fetchError}
        clearError={props.clearError}
        resetKey={props.resetKey}
        itemCount={props.flags.length}
        emptyState={
          <div className='px-4 py-12 text-center'>
            <p
              className='text-muted-foreground'
              data-focus-fallback
              tabIndex={-1}
            >
              {t('extracted.flags.reportIntegrityFlagsTable.noStatusFlagsFound_b50a0a53', {
                status: props.initialStatus !== 'all' ? props.initialStatus : '',
              })}
            </p>
          </div>
        }
      >
        <div className='overflow-hidden rounded-lg bg-card shadow-sm dark:shadow-none'>
          <TableScrollRegion
            aria-label={t(
              'extracted.flags.reportIntegrityFlagsHeader.reportIntegrityFlags_b3271a57',
            )}
          >
            <table className='w-full'>
              <ReportIntegrityFlagsTableHead />
              <tbody className='divide-y'>
                {props.flags.map(flag => (
                  <ReportIntegrityFlagRow
                    key={flag.id}
                    flag={flag}
                    runAction={runAction}
                    state={props}
                  />
                ))}
              </tbody>
            </table>
          </TableScrollRegion>
        </div>
      </InfiniteScroll>
    </div>
  )
}

const FLAGS_TABLE_COLUMNS = [
  ['flagType', 'extracted.flags.reportIntegrityFlagsTable.flagType_5a1e2c90'],
  ['evidence', 'extracted.flags.integrityActions.evidence_f874c9e1'],
  ['target', 'extracted.flags.reportIntegrityFlagsTable.target_7c3f9d21'],
  ['reporters', 'extracted.flags.reportIntegrityFlagsTable.reporters_9b2a4e63'],
  ['newAccountPct', 'extracted.flags.reportIntegrityFlagsTable.newAccountPercent_1d4f6a85'],
  ['created', 'extracted.flags.reportIntegrityFlagsTable.created_d70b9e24'],
  ['status', 'extracted.flags.reportIntegrityFlagsTable.status_920e413c'],
  ['actions', 'extracted.flags.reportIntegrityFlagsTable.actions_ff8059dc'],
] as const

function ReportIntegrityFlagsTableHead() {
  const t = useTranslations()
  return (
    <thead className='border-b bg-muted/50'>
      <tr>
        {FLAGS_TABLE_COLUMNS.map(([key, messageKey]) => (
          <th
            key={key}
            scope='col'
            className='px-4 py-3 text-left text-sm font-medium text-foreground'
          >
            {t(messageKey)}
          </th>
        ))}
      </tr>
    </thead>
  )
}
