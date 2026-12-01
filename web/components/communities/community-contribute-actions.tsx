'use client'

import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import type { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import {
  formatContributionWait,
  getContributionRetryMessage,
} from '@/lib/api/contribution-limit-message'

export type ContributionWait = { kind: 'account' | 'limit'; seconds: number }

export function CommunityContributeActions({
  communitySlug,
  allowReviewPosts,
  allowDataPointPosts,
  contributionWait,
  t,
}: {
  communitySlug: string
  allowReviewPosts: boolean
  allowDataPointPosts: boolean
  contributionWait: ContributionWait | null
  t: ReturnType<typeof useTranslations>
}) {
  const uiLocale = useUiLocale()
  const communityParam = `community=${encodeURIComponent(communitySlug)}`
  /* c8 ignore start -- icon aliases are covered by Vitest; selected browser coverage does not visit community CTAs */
  const StartDiscussionIcon = EntityActionIcons.startDiscussion
  const WriteReviewIcon = EntityActionIcons.writeReview
  const ShareDataPointIcon = EntityActionIcons.shareDataPoint
  /* c8 ignore stop */

  return (
    <div className='space-y-2'>
      <div className='flex flex-wrap gap-2'>
        <Button
          asChild
          size='sm'
        >
          <Link
            href={`/discussions/create?${communityParam}`}
            data-pw='community-feed-start-discussion'
            prefetch={false}
          >
            <StartDiscussionIcon data-icon='inline-start' />
            {t('extracted.communities.communityFeed.startDiscussion_84132a9c')}
          </Link>
        </Button>
        {allowReviewPosts && (
          <Button
            asChild
            size='sm'
            variant='outline'
          >
            <Link
              href={`/reviews/create?${communityParam}`}
              data-pw='community-feed-write-review'
              prefetch={false}
            >
              <WriteReviewIcon data-icon='inline-start' />
              {t('extracted.communities.communityFeed.writeReview_5c39f86e')}
            </Link>
          </Button>
        )}
        {allowDataPointPosts && (
          <Button
            asChild
            size='sm'
            variant='outline'
          >
            <Link
              href={`/data-points/create?${communityParam}`}
              data-pw='community-feed-share-data-point'
              prefetch={false}
            >
              <ShareDataPointIcon data-icon='inline-start' />
              {t('extracted.communities.communityFeed.shareDataPoint_3de8c756')}
            </Link>
          </Button>
        )}
      </div>
      {contributionWait && (
        <p
          className='text-sm text-muted-foreground'
          data-pw='community-feed-contribution-wait'
        >
          {contributionWait.kind === 'account'
            ? t('shared.contributionAccountWaitPosting', {
                wait: formatContributionWait(uiLocale, contributionWait.seconds),
              })
            : `${t('shared.contributionLimitPost')} ${getContributionRetryMessage(t, uiLocale, contributionWait.seconds)}`}
        </p>
      )}
    </div>
  )
}
