'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useTranslations } from '@/lib/i18n/use-translations'
import { createUserPathname } from '@/lib/links/entity-href'
import { formatUtcDate } from '@ts-shared/utils/format'
import { getUserLabel } from '@/lib/users/user-helpers'

export function IntegrityFlagResolvedActor({
  resolvedAt,
  resolvedById,
  resolverUsername,
  resolverDisplayName,
  resolverIsDeleted,
}: {
  resolvedAt: string
  resolvedById: string | null
  resolverUsername: string | null
  resolverDisplayName: string | null
  resolverIsDeleted: boolean | null
}) {
  const t = useTranslations()
  const actorLabel = getUserLabel(
    {
      id: resolvedById ?? undefined,
      username: resolverUsername,
      display_account: { name: resolverDisplayName },
      is_deleted: resolverIsDeleted ?? undefined,
    },
    t,
  )
  return (
    <div className='text-xs text-muted-foreground'>
      <time dateTime={resolvedAt}>{formatUtcDate(resolvedAt)}</time>
      {resolvedById && resolverUsername ? (
        <Link
          href={createUserPathname(resolverUsername)}
          prefetch={false}
          className='block font-mono text-link hover:underline'
        >
          {t('extracted.flags.integrityPenalties.byActor_3cba3612', {
            actor: actorLabel,
          })}
        </Link>
      ) : resolvedById ? (
        <span>{actorLabel}</span>
      ) : null}
    </div>
  )
}

export function IntegrityFlagUnresolvedActions({
  resolution,
  onResolutionChange,
  actions,
  error,
  reconciliationRequired,
  onRetryReconciliation,
}: {
  resolution: string
  onResolutionChange: (value: string) => void
  actions: ReactNode
  error: string | undefined
  reconciliationRequired: boolean | undefined
  onRetryReconciliation: () => void
}) {
  const t = useTranslations()
  const resolutionLabel = t('extracted.flags.reportIntegrityFlagsTable.resolution_d4055faf')
  const resolutionPlaceholder = t('extracted.flags.reportIntegrityFlagsTable.resolution_3da993e6')
  const reconcileButton = (
    <Button
      data-focus-action='reconcile'
      data-pw='integrity-flag-action-row-reconcile'
      size='touchSm'
      variant='outline'
      onClick={onRetryReconciliation}
    >
      {t('extracted.flags.integrityPenalties.reconcile_75147bb1')}
    </Button>
  )

  return (
    <div>
      <div className='flex flex-wrap items-center gap-2'>
        <Select
          value={resolution}
          onValueChange={onResolutionChange}
        >
          <SelectTrigger
            className='h-8 w-36 text-xs'
            aria-label={resolutionLabel}
            data-pw='report-integrity-resolution-select'
          >
            <SelectValue placeholder={resolutionPlaceholder} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='dismissed'>
              {t('extracted.flags.reportIntegrityFlagsTable.dismiss_48845bff')}
            </SelectItem>
          </SelectContent>
        </Select>
        {actions}
      </div>
      {!error && !reconciliationRequired ? null : (
        <div className='mt-2 text-xs text-destructive'>
          <p role='alert'>{error}</p>
          {reconciliationRequired ? (
            <div data-pw='report-integrity-flag-reconciliation'>{reconcileButton}</div>
          ) : null}
        </div>
      )}
    </div>
  )
}
