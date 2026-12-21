import { TopicDetailHeader } from './topic-detail-header'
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
  rssFeedId?: string
  isFollowingRssFeed?: boolean
  displayName?: string
  sourceFeed?: Pick<ViewRssFeed, 'provenance' | 'staff_provenance'> | null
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
  rssFeedId,
  isFollowingRssFeed,
  displayName,
  sourceFeed,
  fediverseInstance,
  hostnameElection,
  children,
}: TopicDetailLayoutProps) {
  return (
    <div className='space-y-4'>
      <TopicDetailHeader
        topic={topic}
        metrics={metrics}
        election={election}
        electionVote={electionVote}
        isFollowing={isFollowing}
        rssFeedId={rssFeedId}
        isFollowingRssFeed={isFollowingRssFeed}
        displayName={displayName}
        sourceFeed={sourceFeed}
      />
      {topic.topic_type === 'fediverse_instance' && (
        <FediverseInstanceMetadata
          topic={topic}
          attributes={fediverseInstance ?? null}
          hostnameElection={hostnameElection ?? null}
        />
      )}
      <TopicDetailTabs
        topicType={topicType}
        topicId={topic.id}
        topicSlug={topic.slug}
        metrics={metrics}
        topicTypeName={topic.topic_type}
        allowReviews={topic.should_allow_reviews}
        referralProgramId={topic.referral_program_id}
        countsAreMinimum={countsAreMinimum}
        isAuthenticated={isAuthenticated}
        isAdmin={isAdmin}
        canViewCrawlHistory={canViewCrawlHistory}
      />
      <div>{children}</div>
    </div>
  )
}
