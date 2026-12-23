'use client'

import { Suspense, use } from 'react'
import { SourceFollowSkeleton } from './topic-section-skeletons'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Star } from 'lucide-react'
import { calculateWeightedAverage } from '@vouchington/utils/format'
import { TopicLogo } from '@/components/shared/topic-logo'
import { TopicVouchDisavowVote } from '@/components/topics/topic-vouch-disavow-vote'
import { ProvenanceBadges } from '@/components/provenance/provenance-badges'
import { useAuth } from '@/lib/auth/context'
import type { ElectionVote } from '@/types/posts'
import type { ViewRssFeed } from '@/types/rss-feeds'
import {
  getTopicTypeLabel,
  type Topic,
  type TopicElection,
  type TopicMetrics,
} from '@/types/topics'
import { topicHref } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { FollowButton as FollowButtonComponent } from '@/components/shared/follow-button'

const FollowButton = dynamic<Parameters<typeof FollowButtonComponent>[0]>(() =>
  import('@/components/shared/follow-button').then(mod => mod.FollowButton),
)

/** `'error'` is a follow state already known to be unreadable; a promise is one still loading. */
export type SourceFollow = 'error' | Promise<{ id: string; following: boolean } | null | 'error'>

interface TopicDetailHeaderProps {
  sourceFollow?: SourceFollow
  topic: Pick<
    Topic,
    | 'id'
    | 'name'
    | 'slug'
    | 'topic_type'
    | 'logo_image_id'
    | 'logo_image_placement'
    | 'provenance'
    | 'staff_provenance'
  >
  /** The source's own feed. A source page shows the feed's provenance, never the topic's. */
  sourceFeed?: Pick<ViewRssFeed, 'provenance' | 'staff_provenance'> | null
  metrics?: Pick<Partial<TopicMetrics>, 'ratings'>
  election?: Pick<TopicElection, 'id' | 'votes_count_up' | 'votes_count_down'> | null
  electionVote?: Pick<ElectionVote, 'choice'> | null
  isFollowing?: boolean
  rssFeedId?: string
  isFollowingRssFeed?: boolean
  displayName?: string
}

export function TopicDetailHeader({
  topic,
  metrics,
  election,
  electionVote,
  isFollowing,
  sourceFollow,
  rssFeedId,
  isFollowingRssFeed,
  displayName,
  sourceFeed,
}: TopicDetailHeaderProps) {
  const t = useTranslations()
  const { currentUser } = useAuth()
  const currentUserId = currentUser?.id
  const averageRating = metrics?.ratings ? calculateWeightedAverage(metrics.ratings.count) : null
  const isSource = topic.topic_type === 'rss_feed'
  const provenanceOwner = isSource ? sourceFeed : topic

  const actions = (
    <FollowActions
      topicId={topic.id}
      isFollowing={isFollowing}
      sourceFollow={sourceFollow}
      rssFeedId={isSource ? rssFeedId : undefined}
      isFollowingRssFeed={isFollowingRssFeed}
    />
  )
  return (
    <div
      data-pw='topic-detail-header'
      className='space-y-4'
    >
      <div className='flex items-start gap-3 sm:gap-4'>
        {topic.logo_image_placement && (
          <div>
            <TopicLogo
              placement={topic.logo_image_placement}
              name={displayName ?? topic.name}
            />
          </div>
        )}
        <div>
          <h1 className='text-xl font-bold wrap-anywhere sm:text-2xl md:text-3xl'>
            <Link
              href={topicHref(topic)}
              prefetch={false}
              className='hover:underline focus-visible:underline'
            >
              {displayName ?? topic.name}
            </Link>
          </h1>
        </div>
      </div>

      <div className='flex flex-wrap items-center gap-1.5'>
        <Badge variant='secondary'>{t(getTopicTypeLabel(topic.topic_type))}</Badge>
        <ProvenanceBadges
          testIdPrefix={isSource ? 'source' : 'topic'}
          provenance={provenanceOwner?.provenance}
          staffProvenance={provenanceOwner?.staff_provenance}
          showClient
        />
      </div>

      <div className='flex flex-wrap items-center gap-2 text-sm text-muted-foreground sm:gap-4'>
        {averageRating !== null && (
          <div className='flex items-center gap-1'>
            <Star className='h-4 w-4 fill-yellow-400 text-yellow-400' />
            <span>{averageRating.toFixed(1)}</span>
          </div>
        )}
        {election && (
          <TopicVouchDisavowVote
            electionId={election.id}
            countUp={election.votes_count_up ?? 0}
            countDown={election.votes_count_down ?? 0}
            existingVoteChoice={
              electionVote?.choice as
                | import('@/lib/api/client/elections').SentimentChoice
                | undefined
            }
            signedOut={!currentUserId}
          />
        )}
        {typeof sourceFollow === 'object' ? (
          <Suspense fallback={<SourceFollowSkeleton />}>{actions}</Suspense>
        ) : (
          actions
        )}
      </div>
    </div>
  )
}

function FollowActions({
  topicId,
  isFollowing,
  sourceFollow,
  rssFeedId,
  isFollowingRssFeed,
}: Pick<
  TopicDetailHeaderProps,
  'isFollowing' | 'sourceFollow' | 'rssFeedId' | 'isFollowingRssFeed'
> & { topicId: string }) {
  const t = useTranslations()
  const source = typeof sourceFollow === 'object' ? use(sourceFollow) : (sourceFollow ?? null)
  const state = source === 'error' ? null : source
  const feedId = state?.id ?? rssFeedId
  const topicButton = {
    entityType: 'topic',
    entityId: topicId,
    isFollowing,
    tooltip: t('extracted.topics.topicDetailHeader.followThisTopicToSeeIts_34a6d300'),
  }
  return (
    <div className='flex flex-wrap items-center gap-2'>
      {source === 'error' && (
        <div role='alert'>{t('extracted.app.error.somethingWentWrong_ab827e3f')}</div>
      )}
      {feedId && (
        <FollowButton
          entityType='rss_feed'
          entityId={feedId}
          isFollowing={state?.following ?? isFollowingRssFeed}
          inactiveLabel={t('extracted.topics.topicDetailHeader.followSource_b91a62b0')}
          activeLabel={t('extracted.topics.topicDetailHeader.followingSource_61443d49')}
          tooltip={t('extracted.topics.topicDetailHeader.followThisSourceToSeeIts_19f3a38d')}
          data-pw='follow-source-button'
        />
      )}
      {feedId ? (
        <FollowButton
          {...topicButton}
          inactiveLabel={t('extracted.topics.topicDetailHeader.followTopic_afc9d3f8')}
          activeLabel={t('extracted.topics.topicDetailHeader.followingTopic_e101254e')}
          data-pw='follow-topic-button'
        />
      ) : (
        <FollowButton {...topicButton} />
      )}
    </div>
  )
}
