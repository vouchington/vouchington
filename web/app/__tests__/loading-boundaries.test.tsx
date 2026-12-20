import { render } from '@testing-library/react'
import type { ComponentType, ReactElement } from 'react'
import { describe, expect, it } from 'vitest'
import PodcastEpisodesLoading from '@/app/(podcasts)/podcast-episodes/loading'
import PodcastsLoading from '@/app/(podcasts)/podcasts/(list)/loading'
import PostsLoading from '@/app/(posts)/posts/(list)/loading'
import StoriesLoading from '@/app/(posts)/stories/loading'
import CardsLoading from '@/app/(topics)/cards/loading'
import DomainsLoading from '@/app/(topics)/domains/(list)/loading'
import InstancesLoading from '@/app/(topics)/instances/loading'
import ReferralProgramsLoading from '@/app/(topics)/referral-programs/loading'
import RewardsProgramStatusesLoading from '@/app/(topics)/rewards-program-statuses/loading'
import RewardsProgramsLoading from '@/app/(topics)/rewards-programs/loading'
import SourcesLoading from '@/app/(topics)/sources/loading'
import SpendingCategoriesLoading from '@/app/(topics)/spending-categories/loading'
import TopicsLoading from '@/app/(topics)/topics/(list)/loading'
import WebSearchLoading from '@/app/(topics)/web-search/loading'
import DisputesLoading from '@/app/(reports)/disputes/loading'
import VideosLoading from '@/app/(videos)/videos/loading'
import ChannelsLoading from '@/app/channels/loading'
import NewsLoading from '@/app/news/loading'
import NewsSourcesLoading from '@/app/news-sources/loading'
import { AsideSkeleton } from '@/components/asides/aside-skeleton'
import { DisputesListSkeleton } from '@/components/disputes/disputes-list-skeleton'
import { DomainListSkeleton } from '@/components/domains/domain-list-skeleton'
import { FeedSkeleton } from '@/components/feed/feed-skeleton'
import { NewsListSkeleton } from '@/components/news/news-list-skeleton'
import { PageWithAside } from '@/components/page-with-aside'
import { PodcastListSkeleton } from '@/components/podcasts/podcast-list-skeleton'
import { PostListSkeleton } from '@/components/posts/post-list-skeleton'
import { SourceListSkeleton } from '@/components/sources/source-list-skeleton'
import { TopicListSkeleton } from '@/components/topics/topic-list-skeleton'

type LoadingBoundaryProps = {
  aside?: ComponentType
  children: ReactElement
  showFooter?: boolean
}

type LoadingBoundary = () => ReactElement<LoadingBoundaryProps>

const loadingBoundaries: Array<{
  aside?: ComponentType
  loading: LoadingBoundary
  name: string
  showFooter?: boolean
  skeleton: ComponentType
  skeletonProps?: { showFilters?: boolean }
}> = [
  {
    aside: AsideSkeleton,
    loading: PodcastEpisodesLoading,
    name: 'podcast episodes',
    skeleton: NewsListSkeleton,
  },
  { loading: PodcastsLoading, name: 'podcasts', showFooter: false, skeleton: PodcastListSkeleton },
  { loading: ChannelsLoading, name: 'channels', skeleton: SourceListSkeleton },
  { loading: NewsSourcesLoading, name: 'news sources', skeleton: SourceListSkeleton },
  { aside: AsideSkeleton, loading: PostsLoading, name: 'posts', skeleton: PostListSkeleton },
  { aside: AsideSkeleton, loading: StoriesLoading, name: 'stories', skeleton: PostListSkeleton },
  { aside: AsideSkeleton, loading: CardsLoading, name: 'cards', skeleton: TopicListSkeleton },
  {
    loading: DomainsLoading,
    name: 'domains',
    showFooter: false,
    skeleton: DomainListSkeleton,
  },
  {
    aside: AsideSkeleton,
    loading: InstancesLoading,
    name: 'instances',
    skeleton: TopicListSkeleton,
  },
  {
    aside: AsideSkeleton,
    loading: ReferralProgramsLoading,
    name: 'referral programs',
    skeleton: TopicListSkeleton,
  },
  {
    aside: AsideSkeleton,
    loading: RewardsProgramStatusesLoading,
    name: 'reward program statuses',
    skeleton: TopicListSkeleton,
  },
  {
    aside: AsideSkeleton,
    loading: RewardsProgramsLoading,
    name: 'reward programs',
    skeleton: TopicListSkeleton,
  },
  {
    aside: AsideSkeleton,
    loading: SpendingCategoriesLoading,
    name: 'spending categories',
    skeleton: TopicListSkeleton,
  },
  {
    loading: SourcesLoading,
    name: 'sources',
    showFooter: false,
    skeleton: SourceListSkeleton,
    skeletonProps: { showFilters: true },
  },
  { aside: AsideSkeleton, loading: TopicsLoading, name: 'topics', skeleton: TopicListSkeleton },
  {
    loading: WebSearchLoading,
    name: 'web search',
    showFooter: false,
    skeleton: SourceListSkeleton,
    skeletonProps: { showFilters: true },
  },
  { aside: AsideSkeleton, loading: VideosLoading, name: 'videos', skeleton: NewsListSkeleton },
  { aside: AsideSkeleton, loading: NewsLoading, name: 'news', skeleton: NewsListSkeleton },
]

const skeletons: Array<{
  component: ComponentType
  count: number
  name: string
}> = [
  { component: AsideSkeleton, count: 4, name: 'aside' },
  { component: DisputesListSkeleton, count: 27, name: 'disputes list' },
  { component: DomainListSkeleton, count: 14, name: 'domain list' },
  { component: FeedSkeleton, count: 6, name: 'feed' },
  { component: NewsListSkeleton, count: 22, name: 'news list' },
  { component: PodcastListSkeleton, count: 9, name: 'podcast list' },
  { component: PostListSkeleton, count: 8, name: 'post list' },
  { component: SourceListSkeleton, count: 14, name: 'source list' },
  { component: TopicListSkeleton, count: 18, name: 'topic list' },
]

describe('list-route loading boundaries', () => {
  it.each(loadingBoundaries)(
    'keeps the $name loader on its intended shell',
    ({ aside, loading, showFooter, skeleton, skeletonProps }) => {
      const element = loading()

      expect(element.type).toBe(PageWithAside)
      expect(element.props.children.type).toBe(skeleton)
      expect(element.props.children.props).toEqual(skeletonProps ?? {})
      expect(element.props.aside).toBe(aside)
      expect(element.props.showFooter).toBe(showFooter)
    },
  )

  it('renders the disputes list skeleton for the disputes route', () => {
    const element = DisputesLoading()

    expect(element.type).toBe(DisputesListSkeleton)
  })

  it.each(skeletons)(
    'renders $count shared primitives in the $name skeleton',
    ({ component, count }) => {
      const Component = component
      const { container } = render(<Component />)

      expect(container.querySelectorAll("[data-pw='skeleton']")).toHaveLength(count)
    },
  )
})
