'use client'

import type { ReactNode } from 'react'
import { CheckCircle } from 'lucide-react'
import type { AvailabilityStatus } from '@/hooks/use-availability-check'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  status: AvailabilityStatus
  /** Label to show (e.g. "slug", "name", "username") */
  label?: string
  /** Slot for the conflict link / text rendered after "… used:" */
  conflict?: ReactNode
}

export function AvailabilityIndicator({ status, label: labelProp, conflict }: Props) {
  const t = useTranslations()

  const label = labelProp ?? t('extracted.ui.availabilityIndicator.slug_cd03861f')

  // The region stays mounted, so that a result that appears in it is announced.
  return (
    <output className='block empty:sr-only'>
      {status === 'available' && (
        <span
          className='flex items-center gap-1 text-xs text-green-700 dark:text-green-500'
          data-pw='availability-indicator-available'
        >
          <CheckCircle
            className='size-3 shrink-0'
            aria-hidden
          />
          {t('extracted.ui.availabilityIndicator.labelAvailable_705eadd4', { label })}
        </span>
      )}
      {status === 'taken' && (
        <span
          className='block text-xs text-destructive'
          data-pw='availability-indicator-taken'
        >
          {conflict ? (
            <>
              {t('extracted.ui.availabilityIndicator.labelUsed_2719ee64', { label })} {conflict}
            </>
          ) : (
            t('extracted.ui.availabilityIndicator.labelIsAlreadyTaken_8502b7f5', { label })
          )}
        </span>
      )}
      {status === 'error' && (
        <span
          className='block text-xs text-muted-foreground'
          data-pw='availability-indicator-error'
        >
          {t('extracted.ui.availabilityIndicator.couldNotVerifyLabelAvailability_a4e95362', {
            label,
          })}
        </span>
      )}
    </output>
  )
}
