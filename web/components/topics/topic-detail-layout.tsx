import { Suspense, type ComponentProps } from 'react'
import { podcastAddress } from './podcast-links'
import { PodcastMenu } from './podcast-menu'
import { SourceTabsSkeleton } from './topic-section-skeletons'
import { TopicDetailHeader, type SourceFollow } from './topic-detail-header'
import { TopicDetailTabs } from './topic-detail-tabs'
import type { ElectionVote } from '@/types/posts'
import type { ViewRssFeed } from '@/types/rss-feeds'
import type { Topic, TopicElection, TopicMetrics } from '@/types/topics'
import type { FediverseInstanceAttributes } from '@/types/fediverse-instances'
import type { HostnameElection } from '@/types/hostnames'
import { FediverseInstanceMetadata } from './fediverse-instance-metadata'

export interface TopicDetailLayoutProps {
  topic: Topic
  metrics?: Partial<TopicMetrics>
  election?: TopicElection | null
  electionVote?: ElectionVote | null
  topicType: string
  isFollowing?: boolean
  countsAreMinimum?: boolean
  isAuthenticated?: boolean
  isAdmin?: boolean
  canViewCrawlHistory?: boolean
  sourceFollow?: SourceFollow
  crawlAccess?: Promise<boolean | null>
  sectionError?: React.ReactNode
  rssFeedId?: string
  isFollowingRssFeed?: boolean
  displayName?: string
  sourceFeed?: ViewRssFeed | null
  fediverseInstance?: FediverseInstanceAttributes | null
  hostnameElection?: HostnameElection | null
  children: React.ReactNode
}

export function TopicDetailLayout({
  topic,
  metrics,
  election,
  electionVote,
  topicType,
  isFollowing,
  countsAreMinimum = false,
  isAuthenticated,
  isAdmin,
  canViewCrawlHistory,
  sourceFollow,
  crawlAccess,
  sectionError,
  rssFeedId,
  isFollowingRssFeed,
  displayName,
  sourceFeed,
  fediverseInstance,
  hostnameElection,
  children,
}: TopicDetailLayoutProps) {
  const podcastUrl = sourceFeed && podcastAddress(sourceFeed)
  const tabs = {
    topicType,
    topicId: topic.id,
    topicSlug: topic.slug,
    metrics,
    topicTypeName: topic.topic_type,
    allowReviews: topic.should_allow_reviews,
    referralProgramId: topic.referral_program_id,
    countsAreMinimum,
    isAuthenticated,
    isAdmin,
  }
  return (
    <div className='space-y-4'>
      <TopicDetailHeader
        topic={topic}
        metrics={metrics}
        election={election}
        electionVote={electionVote}
        isFollowing={isFollowing}
        sourceFollow={sourceFollow}
        rssFeedId={rssFeedId}
        isFollowingRssFeed={isFollowingRssFeed}
        displayName={displayName}
        sourceFeed={sourceFeed}
      />
      {podcastUrl && <PodcastMenu address={podcastUrl} />}
      {topic.topic_type === 'fediverse_instance' && (
        <FediverseInstanceMetadata
          topic={topic}
          attributes={fediverseInstance ?? null}
          hostnameElection={hostnameElection ?? null}
        />
      )}
      {crawlAccess ? (
        <Suspense fallback={<SourceTabsSkeleton />}>
          <SourceTabs
            access={crawlAccess}
            error={sectionError}
            tabs={tabs}
          />
        </Suspense>
      ) : (
        <TopicDetailTabs
          {...tabs}
          canViewCrawlHistory={canViewCrawlHistory}
        />
      )}
      <div>{children}</div>
    </div>
  )
}

async function SourceTabs({
  access,
  error,
  tabs,
}: {
  access: Promise<boolean | null>
  error: React.ReactNode
  tabs: ComponentProps<typeof TopicDetailTabs>
}) {
  const allowed = await access
  return (
    <>
      {allowed === null && error}
      <TopicDetailTabs
        {...tabs}
        canViewCrawlHistory={allowed === true}
      />
    </>
  )
}
