'use client'

import { useMemo } from 'react'
import { EXPERIENCE_TEMPLATES } from '@ts-shared/experiences'
import { isMoney, isMoneyRange } from '@ts-shared/money'
import type { ExperienceTemplateKey } from '@voucha/types/entities/experience'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatMoney } from '@/lib/money'
import { formatMoneyRange } from './experience-detail-format'
import { ExperienceRow } from './experience-detail-fields'

interface Props {
  templateKey: ExperienceTemplateKey | null
  structuredData: unknown
}

export function ExperienceDetail({ templateKey, structuredData }: Props) {
  if (!structuredData || typeof structuredData !== 'object' || Array.isArray(structuredData))
    return null
  return (
    <ExperienceReport
      templateKey={templateKey}
      data={structuredData as Record<string, unknown>}
    />
  )
}

function ExperienceReport({
  templateKey,
  data,
}: {
  templateKey: ExperienceTemplateKey | null
  data: Record<string, unknown>
}) {
  const t = useTranslations()
  const locale = useUiLocale()
  const template = templateKey ? EXPERIENCE_TEMPLATES[templateKey] : undefined
  const attempt = template?.attempts.find(item => item.id === data.attempt)
  const outcome = attempt?.outcomes.find(item => item.id === data.result)
  const occurredOn = typeof data.application_date === 'string' ? data.application_date : null
  const monthOnly = data.occurred_precision === 'month'
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'long',
        ...(monthOnly ? {} : { day: 'numeric' }),
        timeZone: 'UTC',
      }),
    [locale, monthOnly],
  )
  const date = occurredOn ? dateFormatter.format(new Date(`${occurredOn}T00:00:00Z`)) : null
  return (
    <div className='rounded-md border bg-muted/30 p-4 sm:p-6'>
      {template && <p className='font-medium'>{t(template.labelKey)}</p>}
      {attempt && (
        <ExperienceRow
          label={t('shared.experienceTemplate.form.attempt')}
          value={t(attempt.labelKey)}
        />
      )}
      {(outcome || typeof data.outcome_text === 'string') && (
        <ExperienceRow
          label={t('shared.experienceTemplate.form.outcome')}
          value={outcome ? t(outcome.labelKey) : String(data.outcome_text)}
        />
      )}
      {date && (
        <ExperienceRow
          label={t('shared.experienceTemplate.form.date')}
          value={date}
        />
      )}
      {template &&
        [...template.fields, ...template.typedFields].flatMap(field => {
          const value = data[field.id]
          if (value == null) return []
          const option =
            field.kind === 'choice' ? field.options.find(item => item.value === value) : null
          const display = option ? t(option.labelKey) : formatDetail(value)
          return [
            <ExperienceRow
              key={field.id}
              label={t(field.labelKey)}
              value={display}
            />,
          ]
        })}
    </div>
  )

  function formatDetail(value: unknown): string {
    if (isMoney(value)) return formatMoney(value, locale)
    if (isMoneyRange(value)) return formatMoneyRange(value, locale, t)
    if (value === true) return t('shared.experienceTemplate.form.yes')
    if (value === false) return t('shared.experienceTemplate.form.no')
    return typeof value === 'number' || typeof value === 'string' ? String(value) : ''
  }
}
