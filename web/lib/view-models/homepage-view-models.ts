import { calculateWeightedAverage } from '@vouchington/utils/format'
import { communityHref, topicHref } from '@/lib/links/entity-href'
import { getTopicDisplayName, getTopicDisplayTitle } from '@/lib/topics/display-name'
import type { Translator } from '@ts-shared/ui-messages'
import type {
  CommunitiesSearchResponseBody,
  PlatformStatsResponse,
  TopicsResponseBody,
  RssFeedsListResponseBody,
  TrendingTopicsResponse,
} from '@/types/api-responses'
import { getTopicTypeLabel } from '@/types/topics'

interface TrendingFeedPreviewItem {
  id: string
  title: string
  displayName: string
  href: string
}

export type TrendingFeedsViewModel = TrendingFeedPreviewItem[]

interface TrendingTopicPreviewItem {
  id: string
  name: string
  href: string
  typeLabel: ReturnType<typeof getTopicTypeLabel>
  allowReviews: boolean
  averageRating: number | null
  followerCount: number
}

export type TrendingTopicsViewModel = TrendingTopicPreviewItem[]

interface CommunityPreviewItem {
  id: string
  name: string
  href: string
  memberCount: number | null
}

export type TopCommunitiesViewModel = CommunityPreviewItem[]

interface ReferralProgramPreviewItem {
  id: string
  name: string
  href: string
}

export type TopReferralProgramsViewModel = ReferralProgramPreviewItem[]

export type PlatformStatsViewModel = Pick<
  PlatformStatsResponse,
  'experience_count' | 'topic_count' | 'review_count' | 'hostname_count'
>

export function projectTrendingFeeds(
  data: Pick<RssFeedsListResponseBody, 'results'> | null,
  t: Translator,
): TrendingFeedsViewModel | null {
  if (data === null) return null
  return data.results.map(feed => ({
    id: feed.id,
    title: feed.title,
    displayName: getTopicDisplayName(feed.topic, t, { feedType: feed.feed_type }),
    href: topicHref(feed.topic),
  }))
}

export function projectTrendingTopics(
  data: TrendingTopicsResponse | null,
): TrendingTopicsViewModel | null {
  if (data === null) return null
  return data.results.flatMap(result => {
    const topic = data.topics[result.id]
    if (!topic) return []
    const metrics = data.topics_metrics[result.id]
    return [
      {
        id: result.id,
        name: getTopicDisplayTitle(topic),
        href: topicHref(topic),
        typeLabel: getTopicTypeLabel(topic.topic_type),
        allowReviews: topic.should_allow_reviews,
        averageRating: metrics?.ratings?.count
          ? calculateWeightedAverage(metrics.ratings.count)
          : null,
        followerCount: metrics?.bookmarks?.follow ?? 0,
      },
    ]
  })
}

export function projectTopCommunities(
  data: CommunitiesSearchResponseBody | null,
): TopCommunitiesViewModel | null {
  if (data === null) return null
  return data.results.slice(0, 5).flatMap(result => {
    const community = data.communities[result.id]
    if (!community) return []
    return [
      {
        id: result.id,
        name: community.name,
        href: communityHref(community),
        memberCount: data.community_metrics[result.id]?.member_count ?? null,
      },
    ]
  })
}

export function projectTopReferralPrograms(
  data: TopicsResponseBody | null,
): TopReferralProgramsViewModel | null {
  if (data === null) return null
  return data.results.slice(0, 5).flatMap(result => {
    const topic = data.topics[result.id]
    if (!topic) return []
    return [{ id: result.id, name: topic.name, href: topicHref(topic, 'referral-links') }]
  })
}

export function projectPlatformStats(
  data: PlatformStatsResponse | null,
): PlatformStatsViewModel | null {
  if (data === null) return null
  return {
    experience_count: data.experience_count,
    topic_count: data.topic_count,
    review_count: data.review_count,
    hostname_count: data.hostname_count,
  }
}
