'use client'

import { EmptyState } from '@/components/shared/empty-state'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ApplicationReviewEmpty() {
  const t = useTranslations()
  return (
    <div
      data-focus-fallback
      tabIndex={-1}
    >
      <EmptyState
        icon='inbox'
        title={t('extracted.communities.applicationReview.noApplicationsToReview_9bb6376c')}
        description={t(
          'extracted.communities.applicationReview.pendingMemberApplicationsWillShow_3fa568b1',
        )}
        className='rounded-md border bg-card p-4'
      />
    </div>
  )
}
