import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { queueEvent } from '@/lib/api/client/events'
import { CommunityContributeActions } from './community-contribute-actions'
import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HackerNewsReferenceLabel } from '@/components/hacker-news/hacker-news-reference-label'
import { CommunityFeed } from './community-feed'
import type { CommunityPostsResponseBody } from '@/types/api-responses'

const { mockUsePaginatedList } = vi.hoisted(() => ({
  mockUsePaginatedList: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/events'), () => ({ queueEvent: vi.fn<typeof queueEvent>() }))

vi.mock(import('@/hooks/use-paginated-list'), () => ({
  usePaginatedList: mockUsePaginatedList,
}))

vi.mock(import('@/components/shared/infinite-scroll'), () => ({
  InfiniteScroll: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))

vi.mock(import('@/components/shared/paginated-list-footer'), () => ({
  PaginatedListFooter: () => <div />,
}))

vi.mock(
  import('@/components/posts/post-card'),
  () =>
    ({
      PostCard: ({ post, community }: { post: { id: string }; community?: { slug: string } }) => (
        <article
          data-pw='post-card'
          data-community-slug={community?.slug ?? ''}
        >
          {post.id}
          <HackerNewsReferenceLabel entityId={post.id} />
        </article>
      ),
    }) as unknown as typeof import('@/components/posts/post-card'),
)

describe('CommunityFeed', () => {
  const data = {
    results: [{ id: 'post-2', entity_id: 'post-2' }],
    page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    posts: {
      'post-1': { id: 'post-1', community_id: 'community-1' },
      'post-2': { id: 'post-2', community_id: 'community-1' },
    },
    posts_metrics: {},
    post_elections: {},
    markdown_to_html: {},
    communities: {
      'community-1': { id: 'community-1', name: 'Rewards', slug: 'rewards' },
    },
    pinned_post_ids: ['post-1'],
  } as unknown as CommunityPostsResponseBody

  beforeEach(() => {
    mockUsePaginatedList.mockReset()
    mockUsePaginatedList.mockReturnValue({
      pages: [data],
      hasNextPage: false,
      loadingMore: false,
      endCursor: null,
      loadMore: vi.fn<() => void>(),
      fetchError: null,
      clearError: vi.fn<() => void>(),
    })
  })

  describe('impressions', () => {
    const observer = setupInfiniteScrollObserverHarness()

    it('does not observe a feed without public opt-in', () => {
      render(
        <CommunityFeed
          data={data}
          communitySlug='private'
        />,
      )
      expect(screen.getByText('post-2')).toBeInTheDocument()
      expect(observer.mockObserve).not.toHaveBeenCalled()
      expect(queueEvent).not.toHaveBeenCalled()
    })

    it('counts pins first, appends without reobserving, and starts over for a new query', () => {
      const feed = (
        <CommunityFeed
          data={data}
          communitySlug='rewards'
          impressions={{ list_kind: 'community_posts', list_id: 'community-1' }}
        />
      )
      const resetKey = Symbol('query')
      mockUsePaginatedList.mockReturnValue({ pages: [data], resetKey })
      const { rerender } = render(feed)
      const post = screen.getByText('post-2')
      observer.triggerIntersection(false, post)
      expect(queueEvent).not.toHaveBeenCalled()
      observer.triggerIntersection(true, post)
      observer.triggerIntersection(true, post)
      expect(observer.mockUnobserve).toHaveBeenCalledWith(post)
      const page = { ...data, results: [{ id: 'post-3' }], posts: { 'post-3': { id: 'post-3' } } }
      mockUsePaginatedList.mockReturnValue({ pages: [data, page], resetKey })
      rerender(<CommunityFeed {...feed.props} />)
      expect(observer.mockObserve).toHaveBeenCalledTimes(3)
      observer.triggerIntersection(true, screen.getByText('post-3'))
      mockUsePaginatedList.mockReturnValue({ pages: [data], resetKey })
      rerender(
        <CommunityFeed
          {...feed.props}
          nextPageParams={{ sort: 'hot' }}
        />,
      )
      observer.triggerIntersection(true, screen.getByText('post-2'))
      const fields = {
        type: 'impression',
        list_kind: 'community_posts',
        list_id: 'community-1',
        item_kind: 'post',
      }
      expect(vi.mocked(queueEvent).mock.calls).toEqual([
        [{ ...fields, item_id: 'post-2', position: 1 }],
        [{ ...fields, item_id: 'post-3', position: 2 }],
        [{ ...fields, item_id: 'post-2', position: 1 }],
      ])
    })
  })

  it('renders pinned and regular posts without wrapping PostCard in another card', () => {
    render(
      <CommunityFeed
        data={data}
        communitySlug='rewards'
      />,
    )

    expect(document.querySelector('[data-pw="community-feed-pinned-badge"]')).not.toBeNull()

    const cards = [...document.querySelectorAll('[data-pw="post-card"]')]
    expect(cards).toHaveLength(2)
    expect(cards[0]?.getAttribute('data-community-slug')).toBe('rewards')
  })

  it('provides references for pinned posts and continuation posts', () => {
    const firstPage = {
      ...data,
      post_hacker_news_references: { 'post-1': { story_count: 1, comment_count: 0 } },
    }
    const nextPage = {
      ...data,
      results: [{ id: 'post-3', entity_id: 'post-3' }],
      posts: { 'post-3': { ...data.posts['post-2']!, id: 'post-3' } },
      post_hacker_news_references: { 'post-3': { story_count: 0, comment_count: 2 } },
    }
    mockUsePaginatedList.mockReturnValue({
      pages: [firstPage, nextPage],
      hasNextPage: false,
      loadingMore: false,
      loadMore: vi.fn<() => void>(),
      clearError: vi.fn<() => void>(),
    })
    render(
      <CommunityFeed
        data={firstPage}
        communitySlug='rewards'
      />,
    )
    expect(screen.getByText('Seen on Hacker News · 1')).toBeInTheDocument()
    expect(screen.getByText('Mentioned on Hacker News · 2')).toBeInTheDocument()
  })

  it('links active members to enabled global create flows for the community', () => {
    render(
      <CommunityFeed
        data={data}
        communitySlug='rewards'
        contributeActions={
          <CommunityContributeActions
            communitySlug='rewards'
            allowReviewPosts
            allowExperiencePosts
            contributionWait={null}
          />
        }
      />,
    )

    expect(screen.getByText('Start Discussion').closest('a')).toHaveAttribute(
      'href',
      '/discussions/create?community=rewards',
    )
    expect(screen.getByText('Write Review').closest('a')).toHaveAttribute(
      'href',
      '/reviews/create?community=rewards',
    )
    expect(screen.getByText('Share Experience').closest('a')).toHaveAttribute(
      'href',
      '/experiences/create?community=rewards',
    )
  })

  it('shows how long a new account waits next to the start button', () => {
    render(
      <CommunityFeed
        data={data}
        communitySlug='rewards'
        contributeActions={
          <CommunityContributeActions
            communitySlug='rewards'
            allowReviewPosts={false}
            allowExperiencePosts={false}
            contributionWait={{ kind: 'account', seconds: 4 * 86_400 }}
          />
        }
      />,
    )

    expect(screen.getByText('New accounts can post in 4 days.')).toBeInTheDocument()
  })

  it('names the limit and its reset time for a member who hit it', () => {
    render(
      <CommunityFeed
        data={data}
        communitySlug='rewards'
        contributeActions={
          <CommunityContributeActions
            communitySlug='rewards'
            allowReviewPosts={false}
            allowExperiencePosts={false}
            contributionWait={{ kind: 'limit', seconds: 1563 }}
          />
        }
      />,
    )

    expect(
      screen.getByText('You have reached the posting limit. You can try again in 27 minutes.'),
    ).toBeInTheDocument()
  })

  it('omits review and experience links when the community has not enabled them', () => {
    render(
      <CommunityFeed
        data={data}
        communitySlug='rewards'
        contributeActions={
          <CommunityContributeActions
            communitySlug='rewards'
            allowReviewPosts={false}
            allowExperiencePosts={false}
            contributionWait={null}
          />
        }
      />,
    )

    expect(screen.getByText('Start Discussion')).toBeInTheDocument()
    expect(screen.queryByText('Write Review')).toBeNull()
    expect(screen.queryByText('Share Experience')).toBeNull()
  })
})
