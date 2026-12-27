'use client'

import Link from 'next/link'
import { EntityActionIcons } from '@/components/shared/entity-action-icons'
import { EntityBookmarkButton } from '@/components/shared/entity-bookmark-button'
import { RssFeedLink } from '@/components/shared/rss-feed-link'
import { Button } from '@/components/ui/button'
import { ButtonGroup } from '@/components/ui/button-group'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Card } from '@/components/ui/card'
import { topicClaimHref } from '@/lib/links/entity-href'
import { useAuth } from '@/lib/auth/context'
import { buildLoginHref } from '@/lib/auth/login-url'
import { useLoginHref } from '@/hooks/use-login-href'
import type { TopicTypes } from '@/types/topics'
import { useTranslations } from '@/lib/i18n/use-translations'

interface TopicActionsAsideProps {
  topicId: string
  topicType: TopicTypes
  topicSlug: string
  allowReviews?: boolean
  isMuted?: boolean
}

const EXPERIENCE_ELIGIBLE_TYPES = new Set<TopicTypes>(['card', 'bank_account'])

export function TopicActionsAside({
  topicId,
  topicType,
  allowReviews,
  topicSlug,
  isMuted,
}: TopicActionsAsideProps) {
  const t = useTranslations()
  const { currentUser } = useAuth()
  const muteLoginHref = useLoginHref('mute')
  const claimHref = topicClaimHref(topicSlug)
  const showReview = allowReviews !== false
  const showExperience = EXPERIENCE_ELIGIBLE_TYPES.has(topicType)
  const createHref = (section: 'reviews' | 'experiences' | 'discussions') => {
    const href = `/${section}/create?topic_id=${encodeURIComponent(topicId)}`
    return currentUser ? href : buildLoginHref({ next: href })
  }
  /* c8 ignore start -- icon aliases are covered by Vitest; selected browser coverage does not visit topic aside actions */
  const ShareExperienceIcon = EntityActionIcons.shareExperience
  const StartDiscussionIcon = EntityActionIcons.startDiscussion
  const WriteReviewIcon = EntityActionIcons.writeReview
  /* c8 ignore stop */

  return (
    <Card className='p-4'>
      <h2 className='text-sm font-semibold'>
        {t('extracted.topics.topicActionsAside.actions_ff8059dc')}
      </h2>
      <ButtonGroup className='mt-3'>
        {/* RSS Feed link renders in both signed-in (as button) and signed-out (full-width label) states */}
        <RssFeedLink
          href={`/rss/posts?topics=${encodeURIComponent(topicSlug)}`}
          label={t('extracted.topics.topicActionsAside.rssFeed_7f1ae116')}
          asButton={!!currentUser}
          withLabel={!currentUser}
          data-pw='topic-rss-feed-aside'
        />
        {currentUser ? (
          <EntityBookmarkButton
            entityType='topic'
            entityId={topicId}
            preset='mute'
            size='touchSm'
            initialActive={isMuted}
            tooltip={t('extracted.topics.topicActionsAside.hideThisTopicFromYourFeed_fd153c8d')}
          />
        ) : (
          <Button
            variant='outline'
            size='touchSm'
            asChild
          >
            <Link
              href={muteLoginHref}
              data-pw='topic-mute-login-link'
            >
              {t('extracted.topics.topicActionsAside.mute_8dd6857b')}
            </Link>
          </Button>
        )}
      </ButtonGroup>
      <TooltipProvider delayDuration={0}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant='ghost'
              size='sm'
              className='mt-2'
              asChild
            >
              <Link
                href={currentUser ? claimHref : buildLoginHref({ next: claimHref })}
                prefetch={false}
              >
                {t('extracted.topicid.page.claimThisTopic_513ea018')}
              </Link>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {t('extracted.topicid.page.verifyYourRelationshipToThisTopic_2c72fbba')}
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <div className='border-t mt-3 pt-3'>
        <p className='mb-2 text-xs text-muted-foreground'>
          {t('extracted.topics.topicActionsAside.contribute_97b0c61b')}
        </p>
        <div className='flex flex-col gap-1'>
          {showReview && (
            <Button
              variant='ghost'
              size='sm'
              className='h-auto justify-start gap-2 px-2 py-2'
              asChild
            >
              <Link
                data-pw='topic-actions-aside-write-review'
                href={createHref('reviews')}
                prefetch={false}
              >
                <WriteReviewIcon data-icon='inline-start' />
                {t('extracted.topics.topicActionsAside.writeAReview_95627b89')}
              </Link>
            </Button>
          )}
          {showExperience && (
            <Button
              variant='ghost'
              size='sm'
              className='h-auto justify-start gap-2 px-2 py-2'
              asChild
            >
              <Link
                data-pw='topic-actions-aside-share-experience'
                href={createHref('experiences')}
                prefetch={false}
              >
                <ShareExperienceIcon data-icon='inline-start' />
                {t('extracted.topics.topicActionsAside.shareAExperience_9215baa0')}
              </Link>
            </Button>
          )}
          <Button
            variant='ghost'
            size='sm'
            className='h-auto justify-start gap-2 px-2 py-2'
            asChild
          >
            <Link
              data-pw='topic-actions-aside-start-discussion'
              href={createHref('discussions')}
              prefetch={false}
            >
              <StartDiscussionIcon data-icon='inline-start' />
              {t('extracted.topics.topicActionsAside.startADiscussion_b007cae1')}
            </Link>
          </Button>
        </div>
      </div>
    </Card>
  )
}
