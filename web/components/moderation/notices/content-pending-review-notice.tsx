'use client'

import { Clock } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useTranslations } from '@/lib/i18n/use-translations'

/**
 * Shown alongside post content when the authenticated viewer is the post
 * author and the post is still waiting on clearance review
 * (clearance_status === 'pending' or 'in_review').
 *
 * The caller is responsible for the render-gate condition:
 *   (post.clearance_status === 'pending' || post.clearance_status === 'in_review') && isOwner
 */
export function ContentPendingReviewNotice() {
  const t = useTranslations()
  return (
    <Alert>
      <Clock
        className='h-4 w-4'
        aria-hidden='true'
      />
      <AlertTitle>{t('moderation.notices.contentPendingReview.title')}</AlertTitle>
      <AlertDescription>
        {t('moderation.notices.contentPendingReview.description')}
      </AlertDescription>
    </Alert>
  )
}
