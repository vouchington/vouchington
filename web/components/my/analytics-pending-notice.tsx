'use client'

import { useLandingPageAnalyticsPolling } from './use-landing-page-analytics-polling'

/** Rendered only while the analytics are pending; it owns the bounded refresh polling. */
export function AnalyticsPendingNotice() {
  const { gaveUp } = useLandingPageAnalyticsPolling()

  return (
    <output className='rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground'>
      {gaveUp
        ? 'Analytics are still being computed. Reload this page in a minute.'
        : 'Computing your analytics. This page updates when they are ready.'}
    </output>
  )
}
