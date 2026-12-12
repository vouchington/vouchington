'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { formatNumber } from '@ts-shared/utils/format'

type EvidenceProps = {
  details: Record<string, unknown>
}

function count(details: Record<string, unknown>, key: string): number | null {
  const value = details[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

export function IntegrityFlagEvidence({ details }: EvidenceProps) {
  const t = useTranslations()
  const locale = useUiLocale()
  const threshold = count(details, 'threshold')
  const windowMinutes = count(details, 'window_minutes')
  const ageDays = count(details, 'new_account_age_days')
  const newAccountCount = count(details, 'new_account_reporter_count')
  const hasEvidence =
    threshold !== null || windowMinutes !== null || ageDays !== null || newAccountCount !== null

  if (!hasEvidence) return <span aria-hidden='true'>—</span>
  return (
    <div className='space-y-1'>
      {newAccountCount !== null && (
        <div>
          {t('extracted.admin.integrityFlagEvidence.newAccountReporters')}:{' '}
          {formatNumber(newAccountCount, locale)}
        </div>
      )}
      {threshold !== null && (
        <div>
          {t('extracted.admin.integrityFlagEvidence.threshold')}: {formatNumber(threshold, locale)}
        </div>
      )}
      {windowMinutes !== null && (
        <div>
          {t('extracted.admin.integrityFlagEvidence.windowMinutes')}:{' '}
          {formatNumber(windowMinutes, locale)}
        </div>
      )}
      {ageDays !== null && (
        <div>
          {t('extracted.admin.integrityFlagEvidence.accountAgeDays')}:{' '}
          {formatNumber(ageDays, locale)}
        </div>
      )}
    </div>
  )
}
