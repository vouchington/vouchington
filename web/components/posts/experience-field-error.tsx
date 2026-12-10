'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
import {
  experienceFieldErrorId,
  type ExperienceFieldErrors,
  type ExperienceFieldKey,
} from './experience-validation'

/** Inline, catalog-copy error for one experience field; renders nothing when the field is fine. */
export function ExperienceFieldError({
  errors,
  field,
  vertical,
}: {
  errors: ExperienceFieldErrors | undefined
  field: ExperienceFieldKey
  vertical?: ExperienceTemplateKey
}) {
  const t = useTranslations()
  const kind = errors?.[field]
  if (!kind) return null
  let message = t('shared.experienceForm.fieldInvalid')
  if (kind === 'required') {
    if (field === 'result') message = t('shared.experienceForm.resultRequired')
    else if (field === 'credit_score_range') {
      message = t('shared.experienceForm.creditScoreRangeRequired')
    } else if (vertical === 'bank_account') message = t('shared.experienceForm.bankAccountRequired')
    else message = t('shared.experienceForm.cardRequired')
  }
  return (
    <p
      id={experienceFieldErrorId(field)}
      role='alert'
      className='text-xs text-destructive'
    >
      {message}
    </p>
  )
}
