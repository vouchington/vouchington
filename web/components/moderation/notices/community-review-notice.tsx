'use client'

import { Clock, ShieldAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { PostResponseBody } from '@/types/api-responses'

export type CommunityReviewState = NonNullable<PostResponseBody['community_review_state']>

const notices = {
  pending_approval: {
    Icon: Clock,
    title: 'moderation.notices.communityPendingApproval.title',
    description: 'moderation.notices.communityPendingApproval.description',
  },
  automod_held: {
    Icon: ShieldAlert,
    title: 'moderation.notices.communityAutomodHeld.title',
    description: 'moderation.notices.communityAutomodHeld.description',
  },
  community_removed: {
    Icon: ShieldAlert,
    title: 'moderation.notices.communityRemoved.title',
    description: 'moderation.notices.communityRemoved.description',
  },
} as const satisfies Record<CommunityReviewState, unknown>

/**
 * Tells the author why their community post is hidden from others, or a community moderator why a
 * removed post is read-only. Never names the rule.
 */
export function CommunityReviewNotice({ state }: { state: CommunityReviewState }) {
  const t = useTranslations()
  const { Icon, title, description } = notices[state]
  return (
    <Alert>
      <Icon
        className='h-4 w-4'
        aria-hidden='true'
      />
      <AlertTitle>{t(title)}</AlertTitle>
      <AlertDescription>{t(description)}</AlertDescription>
    </Alert>
  )
}
