import { streamsTopicLists } from '@/components/topics/topic-stream'
import { notFound } from 'next/navigation'
import { getMembership } from '@/lib/api/server'
import { getFediverseInstance } from '@/lib/api/server/fediverse'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { canCurrentUserViewCrawlHistory } from '@/lib/permissions/can-view-crawl-history'
import { getTopicTypeSlug, type Topic, type TopicTypes } from '@/types/topics'
import type { User } from '@/types/user'
import { observeSectionRequest } from '@/components/shared/stream-section'

export function shouldStreamTopicRoute(topic: Topic, pathname: string | null) {
  // Root, discussions, management and crawl detail routes still have downstream gates.
  const section = pathname?.split('/')[3]
  const stream =
    streamsTopicLists(getTopicTypeSlug(topic.topic_type)) &&
    !!section &&
    ['posts', 'news', 'latest', 'experiences', 'reviews', 'referral-links'].includes(section)
  if (stream && section === 'reviews' && !topic.should_allow_reviews) notFound()
  if (stream && section === 'referral-links' && !topic.referral_program_id) notFound()
  return stream
}

export async function loadTopicResources(
  topicId: string,
  topicType: TopicTypes,
  currentUser: User | null,
  stream: boolean,
) {
  const feeds = getRssFeeds({
    searchParams: { topic: topicId, include_descendants: true, enabled: true, limit: 1 },
  })
  if (stream) observeSectionRequest(feeds, 'topic-feeds')
  const ownFeed =
    topicType === 'rss_feed' ? getRssFeeds({ searchParams: { topic: topicId, limit: 1 } }) : null
  const membership =
    topicType === 'rss_feed' && currentUser && !currentUser.roles.includes('administrator')
      ? getMembership()
      : null
  if (stream && membership) observeSectionRequest(membership, 'topic-membership')
  const [readyFeeds, ownRssFeedResult, fediverseInstanceData, readyMembership] = await Promise.all([
    stream ? null : feeds,
    ownFeed,
    topicType === 'fediverse_instance' ? getFediverseInstance(topicId) : null,
    stream ? null : membership,
  ])
  // An empty own-feed lookup falls back to the first enabled descendant for the breadcrumb.
  const rssFeeds =
    stream && ownFeed && !ownRssFeedResult?.results[0] ? await feeds.catch(() => null) : readyFeeds
  if (topicType === 'fediverse_instance' && !fediverseInstanceData) {
    notFound()
  }
  const canViewCrawlHistory =
    topicType === 'rss_feed' &&
    canCurrentUserViewCrawlHistory(currentUser, readyMembership?.membership ?? null)
  const crawlAccess = stream
    ? membership
        ?.then(result => canCurrentUserViewCrawlHistory(currentUser, result.membership))
        .catch(() => null)
    : undefined
  const sourceFollow =
    stream && topicType === 'rss_feed'
      ? feeds
          .then(data => {
            const feed = data.results[0]
            return feed
              ? { id: feed.id, following: data.bookmarks?.[feed.id]?.follow ?? false }
              : null
          })
          .catch(() => 'error' as const)
      : undefined
  return {
    feeds,
    rssFeeds,
    ownRssFeedResult,
    canViewCrawlHistory,
    crawlAccess,
    sourceFollow,
    fediverseInstanceData,
  }
}
