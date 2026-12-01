import { useMemo } from 'react'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { AdminModerationReportCluster } from './reports-client-types'

/** Report count text for a cluster; capped counts render compact with a trailing `+`. */
export function useReportCountLabel(cluster: AdminModerationReportCluster, uiLocale: string) {
  const t = useTranslations()
  const compactNumberFormat = useMemo(
    () =>
      new Intl.NumberFormat(uiLocale, {
        notation: 'compact',
        maximumFractionDigits: 1,
        roundingMode: 'floor',
      }),
    [uiLocale],
  )
  const exactNumberFormat = useMemo(() => new Intl.NumberFormat(uiLocale), [uiLocale])
  const displayedReportCount = compactNumberFormat.format(cluster.report_count)
  const exactReportLabel = t('shared.countLabel.format', {
    count: cluster.report_count,
    unit: 'report',
  })
  return exactReportLabel.replace(
    exactNumberFormat.format(cluster.report_count),
    cluster.report_count_capped
      ? `${displayedReportCount}+`
      : exactNumberFormat.format(cluster.report_count),
  )
}
