/**
 * Empty state helper for media feed pages (news, podcasts, videos).
 * Uses a data table to stay within the 200-line limit.
 */
import type { ReactNode } from 'react'
import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import Link from 'next/link'
import { EmptyState } from '@/components/shared/empty-state'
import { Button } from '@/components/ui/button'
import type {
  NewsFeedRouteConfig,
  PodcastFeedRouteConfig,
  VideoFeedRouteConfig,
} from '@/lib/feed-route-configs'

export type MediaFeedRouteConfig =
  | NewsFeedRouteConfig
  | PodcastFeedRouteConfig
  | VideoFeedRouteConfig

type Category = MediaFeedRouteConfig['category']
type FeedType = MediaFeedRouteConfig['feedType']

interface EmptyStateSpec {
  title: MessageKey
  description: MessageKey
  actions: { label: MessageKey; href: string }[]
}

const EMPTY_STATES: Partial<Record<FeedType, Partial<Record<Category, EmptyStateSpec>>>> & {
  any: Record<Category, EmptyStateSpec>
} = {
  follow_rss_feeds: {
    podcasts: {
      title: 'shared.feedEmpty.noEpisodes',
      description: 'shared.feedEmpty.followPodcasts',
      actions: [{ label: 'shared.feedEmpty.browsePodcasts', href: '/podcasts' }],
    },
    videos: {
      title: 'shared.feedEmpty.noVideos',
      description: 'shared.feedEmpty.followChannels',
      actions: [{ label: 'shared.feedEmpty.browseChannels', href: '/channels' }],
    },
    news: {
      title: 'shared.feedEmpty.noArticles',
      description: 'shared.feedEmpty.followSources',
      actions: [{ label: 'shared.feedEmpty.browseSources', href: '/sources' }],
    },
  },
  follow_users: {
    podcasts: {
      title: 'shared.feedEmpty.noSharedEpisodes',
      description: 'shared.feedEmpty.followPeopleEpisodes',
      actions: [
        {
          label: 'extracted.feed.feedPostListPage.findFriends_d4864039',
          href: '/my/friend-recommendations',
        },
      ],
    },
    videos: {
      title: 'shared.feedEmpty.noSharedVideos',
      description: 'shared.feedEmpty.followPeopleVideos',
      actions: [
        {
          label: 'extracted.feed.feedPostListPage.findFriends_d4864039',
          href: '/my/friend-recommendations',
        },
      ],
    },
    news: {
      title: 'shared.feedEmpty.noSharedArticles',
      description: 'shared.feedEmpty.followPeopleArticles',
      actions: [
        {
          label: 'extracted.feed.feedPostListPage.findFriends_d4864039',
          href: '/my/friend-recommendations',
        },
      ],
    },
  },
  follow_communities: {
    news: {
      title: 'shared.communityNews.empty',
      description: 'shared.feedEmpty.followCommunities',
      actions: [
        {
          label: 'extracted.feed.feedPostListPage.browseCommunities_4f63de11',
          href: '/communities',
        },
      ],
    },
  },
  follow_topics: {
    podcasts: {
      title: 'shared.feedEmpty.noEpisodes',
      description: 'shared.feedEmpty.topicEpisodes',
      actions: [
        { label: 'extracted.feed.feedPostListPage.browseTopics_58b290ad', href: '/topics' },
      ],
    },
    videos: {
      title: 'shared.feedEmpty.noVideos',
      description: 'shared.feedEmpty.topicVideos',
      actions: [
        { label: 'extracted.feed.feedPostListPage.browseTopics_58b290ad', href: '/topics' },
      ],
    },
    news: {
      title: 'shared.communityNews.empty',
      description: 'shared.feedEmpty.topicNews',
      actions: [
        { label: 'extracted.feed.feedPostListPage.browseTopics_58b290ad', href: '/topics' },
      ],
    },
  },
  any: {
    podcasts: {
      title: 'shared.feedEmpty.podcasts',
      description: 'shared.feedEmpty.podcastsHint',
      actions: [
        { label: 'shared.feedEmpty.browsePodcasts', href: '/podcasts' },
        { label: 'extracted.feed.feedPostListPage.browseTopics_58b290ad', href: '/topics' },
      ],
    },
    videos: {
      title: 'shared.feedEmpty.videos',
      description: 'shared.feedEmpty.videosHint',
      actions: [
        { label: 'shared.feedEmpty.browseChannels', href: '/channels' },
        { label: 'extracted.feed.feedPostListPage.browseTopics_58b290ad', href: '/topics' },
      ],
    },
    news: {
      title: 'shared.feedEmpty.news',
      description: 'shared.feedEmpty.newsHint',
      actions: [
        { label: 'shared.feedEmpty.browseSources', href: '/sources' },
        { label: 'extracted.feed.feedPostListPage.browseTopics_58b290ad', href: '/topics' },
      ],
    },
  },
}

function renderEmptyState(
  { title, description, actions }: EmptyStateSpec,
  t: Translator,
): ReactNode {
  return (
    <EmptyState
      icon='inbox'
      title={t(title)}
      description={t(description)}
    >
      <div className='flex gap-2'>
        {actions.map(({ label, href }) => (
          <Button
            key={href}
            asChild
            variant='outline'
            size='default'
          >
            <Link
              data-pw='feed-media-empty-states-action'
              href={href}
              prefetch={false}
            >
              {t(label)}
            </Link>
          </Button>
        ))}
      </div>
    </EmptyState>
  )
}

export function getMediaFeedEmptyState(
  feedType: FeedType,
  category: Category,
  t: Translator,
): ReactNode {
  const byCategory = EMPTY_STATES[feedType] ?? EMPTY_STATES.any
  const spec = byCategory[category] ?? EMPTY_STATES.any[category]
  return renderEmptyState(spec, t)
}
