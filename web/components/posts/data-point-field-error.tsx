'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import type { DataPointVertical } from '@voucha/types/entities/data-point'
import {
  dataPointFieldErrorId,
  type DataPointFieldErrors,
  type DataPointFieldKey,
} from './data-point-validation'

/** Inline, catalog-copy error for one data point field; renders nothing when the field is fine. */
export function DataPointFieldError({
  errors,
  field,
  vertical,
}: {
  errors: DataPointFieldErrors | undefined
  field: DataPointFieldKey
  vertical?: DataPointVertical
}) {
  const t = useTranslations()
  const kind = errors?.[field]
  if (!kind) return null
  let message = t('shared.dataPointForm.fieldInvalid')
  if (kind === 'required') {
    if (field === 'result') message = t('shared.dataPointForm.resultRequired')
    else if (field === 'credit_score_range') {
      message = t('shared.dataPointForm.creditScoreRangeRequired')
    } else if (vertical === 'bank_account') message = t('shared.dataPointForm.bankAccountRequired')
    else message = t('shared.dataPointForm.cardRequired')
  }
  return (
    <p
      id={dataPointFieldErrorId(field)}
      role='alert'
      className='text-xs text-destructive'
      data-pw='data-point-field-error'
    >
      {message}
    </p>
  )
}
