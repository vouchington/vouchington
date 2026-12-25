'use client'

import { Clock, ShieldAlert } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { PostResponseBody } from '@/types/api-responses'
import { isReadOnlyCommunityReview } from '@/lib/post-editability'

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
  community_rejected: {
    Icon: ShieldAlert,
    title: 'moderation.notices.communityRejected.title',
    description: 'moderation.notices.communityRejected.description',
  },
  community_removed: {
    Icon: ShieldAlert,
    title: 'moderation.notices.communityRemoved.title',
    description: 'moderation.notices.communityRemoved.description',
  },
} as const satisfies Record<CommunityReviewState, unknown>

/**
 * Tells the author why their community post is hidden from others, or a community moderator why a
 * removed post is read-only. Never names the rule. Shows a moderator's rejection reason as plain
 * text when present.
 */
export function CommunityReviewNotice({
  state,
  rejectionReason,
}: {
  state: CommunityReviewState
  rejectionReason?: string | null
}) {
  const t = useTranslations()
  const { Icon, title, description } = notices[state]
  const trimmedReason = isReadOnlyCommunityReview(state) ? rejectionReason?.trim() || null : null
  return (
    <Alert>
      <Icon
        className='h-4 w-4'
        aria-hidden='true'
      />
      <AlertTitle>{t(title)}</AlertTitle>
      <AlertDescription>
        <p>{t(description)}</p>
        {trimmedReason ? (
          <p
            className='mt-2 whitespace-pre-wrap wrap-anywhere text-foreground'
            data-pw='community-rejection-reason'
          >
            <span className='font-medium'>
              {t('moderation.notices.communityRejected.reasonLabel')}
            </span>{' '}
            {trimmedReason}
          </p>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}
