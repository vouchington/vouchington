'use client'

import { useTranslations } from '@/lib/i18n/use-translations'

export function ModQueueEmpty() {
  const t = useTranslations()
  return (
    <div
      className='rounded-md border bg-card p-4 text-center'
      data-pw='mod-queue-empty'
      data-moderation-queue-end
      tabIndex={-1}
    >
      <p className='text-muted-foreground'>
        {t('extracted.communities.modQueue.noPostsOrReportsPendingReview_2f0c01ac')}
      </p>
    </div>
  )
}
