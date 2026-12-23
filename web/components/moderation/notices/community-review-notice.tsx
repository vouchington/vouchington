'use client'

import { Clock, ShieldAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { PostResponseBody } from '@/types/api-responses'

export type CommunityReviewState = NonNullable<PostResponseBody['community_review_state']>

/** Tells the author why their community post is hidden from others. Never names the rule. */
export function CommunityReviewNotice({ state }: { state: CommunityReviewState }) {
  const t = useTranslations()
  const held = state === 'automod_held'
  const Icon = held ? ShieldAlert : Clock
  return (
    <Alert>
      <Icon
        className='h-4 w-4'
        aria-hidden='true'
      />
      <AlertTitle>
        {held
          ? t('moderation.notices.communityAutomodHeld.title')
          : t('moderation.notices.communityPendingApproval.title')}
      </AlertTitle>
      <AlertDescription>
        {held
          ? t('moderation.notices.communityAutomodHeld.description')
          : t('moderation.notices.communityPendingApproval.description')}
      </AlertDescription>
    </Alert>
  )
}
