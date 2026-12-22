'use client'

import { useTranslations } from '@/lib/i18n/use-translations'
import { useLandingPageAnalyticsPolling } from './use-landing-page-analytics-polling'

/** Rendered only while the analytics are pending; it owns the bounded refresh polling. */
export function AnalyticsPendingNotice() {
  const t = useTranslations()
  const { gaveUp } = useLandingPageAnalyticsPolling()

  return (
    <output className='rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground'>
      {t(
        gaveUp
          ? 'extracted.my.analyticsPendingNotice.reloadInAMinute'
          : 'shared.landingPageAnalytics.computing',
      )}
    </output>
  )
}
