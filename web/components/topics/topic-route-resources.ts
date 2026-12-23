import { streamsTopicLists } from '@/components/topics/topic-stream'
import { notFound } from 'next/navigation'
import { getMembership } from '@/lib/api/server'
import { getFediverseInstance } from '@/lib/api/server/fediverse'
import { getDescendantRssFeeds, getOwnRssFeeds } from '@/lib/navigation/source-nav-intent'
import { canCurrentUserViewCrawlHistory } from '@/lib/permissions/can-view-crawl-history'
import { getTopicTypeSlug, type Topic, type TopicTypes } from '@/types/topics'
import type { User } from '@/types/user'
import type { SourceFollow } from './topic-detail-header'
import { observeSectionRequest } from '@/components/shared/stream-section'
import { readOptionalSection } from '@/components/shared/read-optional-section'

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
  const feeds = getDescendantRssFeeds(topicId)
  if (stream) observeSectionRequest(feeds, 'topic-feeds')
  const ownFeed = topicType === 'rss_feed' ? getOwnRssFeeds(topicId) : null
  const membership =
    topicType === 'rss_feed' && currentUser && !currentUser.roles.includes('administrator')
      ? getMembership()
      : null
  if (stream && membership) observeSectionRequest(membership, 'topic-membership')
  const [readyFeeds, ownRssFeedResult, fediverseInstanceData, readyMembership] = await Promise.all([
    // The page stands without the feeds: a failed read only costs what they would have filled in.
    stream ? null : readOptionalSection(feeds, 'topic-feeds'),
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
  let sourceFollow: SourceFollow | undefined
  if (stream && topicType === 'rss_feed') {
    sourceFollow = feeds
      .then(data => {
        const feed = data.results[0]
        return feed ? { id: feed.id, following: data.bookmarks?.[feed.id]?.follow ?? false } : null
      })
      .catch(() => 'error' as const)
  } else if (topicType === 'rss_feed' && currentUser && !readyFeeds) {
    sourceFollow = 'error'
  }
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
