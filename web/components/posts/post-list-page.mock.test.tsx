import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { useHackerNewsConfig } from '@/components/hacker-news/hacker-news-config-context'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { PostListPage } from './post-list-page'

vi.mock(import('@/lib/api/server/hacker-news-config'), () => ({
  getHackerNewsConfig: vi
    .fn<typeof import('@/lib/api/server/hacker-news-config').getHackerNewsConfig>()
    .mockResolvedValue({ references_visible: true, post_time_range_cap: '1y' }),
}))

vi.mock(
  import('next/link'),
  () =>
    ({
      default: ({
        children,
        href,
        ...props
      }: {
        children: ReactNode
        href: string
        [k: string]: unknown
      }) => (
        <a
          href={href}
          {...props}
        >
          {children}
        </a>
      ),
    }) as unknown as typeof import('next/link'),
)

vi.mock(import('@/lib/api/server'), () => ({
  getPosts: vi.fn<VitestLooseMock>().mockResolvedValue({ items: [], cursor: null }),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue(null),
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode }) => (
    <div data-testid='page-with-aside'>{children}</div>
  ),
}))

vi.mock(
  import('@/components/asides/posts-discovery-aside'),
  () =>
    ({
      PostsDiscoveryAside: () => null,
    }) as unknown as typeof import('@/components/asides/posts-discovery-aside'),
)

vi.mock(import('@/components/posts/post-list'), () => ({
  PostList: () => <div>post list</div>,
}))

vi.mock(import('@/components/admin/admin-moderation-button'), () => ({
  default: () => <div data-testid='admin-moderation-button' />,
}))

vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: () => <div data-testid='follower-share-actions' />,
}))

vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: () => <button type='button'>Save</button>,
}))

vi.mock(import('@/components/posts/post-filters'), () => ({
  PostFilters: () => {
    const config = useHackerNewsConfig()
    return <output>{config.references_visible ? config.post_time_range_cap : 'disabled'}</output>
  },
}))

vi.mock(import('@/components/posts/post-view-toggle'), () => ({
  PostViewToggle: () => <div>view toggle</div>,
}))

vi.mock(import('@/components/posts/post-list-top-section'), () => ({
  PostListTopSection: ({ filters }: { filters: ReactNode }) => <div>{filters}</div>,
}))

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

vi.mock(import('@/lib/seo/structured-data'), () => ({
  createCollectionPageSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))
vi.mock(import('@/lib/seo/structured-data-breadcrumbs'), () => ({
  createBreadcrumbSchema: vi.fn<VitestLooseMock>().mockReturnValue({}),
}))

vi.mock(import('@/components/ui/breadcrumb'), () => ({
  Breadcrumbs: () => <nav>breadcrumbs</nav>,
}))

vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: () => <div>page header</div>,
}))

vi.mock(import('@/components/shared/empty-state'), () => ({
  EmptyState: () => <div>empty state</div>,
}))

vi.mock(
  import('@/components/ui/button'),
  () =>
    ({
      Button: ({ children }: { children: ReactNode }) => <button type='button'>{children}</button>,
    }) as unknown as typeof import('@/components/ui/button'),
)

const mockConfig = {
  title: 'extracted.lib.routeConfigs.discussions_60157cfc' as const,
  description:
    'extracted.lib.routeConfigs.joinDiscussionsAboutProductsServicesAnd_5e82b04a' as const,
  postTypes: ['discussion' as const],
  pluralPath: 'discussions',
  singularPath: 'discussion',
}

describe('PostListPage', () => {
  it('starts an unfiltered list before the Hacker News config resolves', async () => {
    const { getPosts } = await import('@/lib/api/server')
    const config = Promise.withResolvers<Awaited<ReturnType<typeof getHackerNewsConfig>>>()
    const started = Promise.withResolvers<void>()
    vi.mocked(getHackerNewsConfig).mockImplementationOnce(() => {
      started.resolve()
      return config.promise
    })
    vi.mocked(getPosts).mockClear()
    const page = PostListPage({ config: mockConfig, searchParams: Promise.resolve({}) })
    try {
      await started.promise
      expect(getPosts).toHaveBeenCalledOnce()
    } finally {
      config.resolve({ references_visible: true, post_time_range_cap: '1m' })
      await page
    }
  })

  it('keeps the filter and query on the same server snapshot across navigation', async () => {
    const props = { config: mockConfig, searchParams: Promise.resolve({ hacker_news: '1' }) }
    const { getPosts } = await import('@/lib/api/server')
    vi.mocked(getHackerNewsConfig).mockResolvedValueOnce({
      references_visible: true,
      post_time_range_cap: '1m',
    })
    const view = render(await PostListPage(props))
    expect(screen.getByText('1m')).toBeInTheDocument()
    expect(getPosts).toHaveBeenLastCalledWith({
      searchParams: expect.objectContaining({ has_hacker_news_references: true, time_range: '1m' }),
    })
    vi.mocked(getHackerNewsConfig).mockResolvedValueOnce({
      references_visible: false,
      post_time_range_cap: '1m',
    })
    view.rerender(await PostListPage(props))
    expect(screen.getByText('disabled')).toBeInTheDocument()
    expect(vi.mocked(getPosts).mock.calls.at(-1)?.[0]?.searchParams).not.toHaveProperty(
      'has_hacker_news_references',
    )
  })

  it('limits the list to one experience template', async () => {
    await PostListPage({
      config: { ...mockConfig, postTypes: ['experience' as const], pluralPath: 'experiences' },
      searchParams: Promise.resolve({}),
      experienceTemplate: 'employer',
    })

    const { getPosts } = await import('@/lib/api/server')
    expect(getPosts).toHaveBeenLastCalledWith({
      searchParams: {
        post_types: 'experience',
        experience_template_key: 'employer',
        sort: 'hot',
        limit: 25,
      },
    })
  })

  it('preserves legacy topics query params for bookmarked post list URLs', async () => {
    await PostListPage({
      config: mockConfig,
      searchParams: Promise.resolve({ topics: 'topic-1,topic-2' }),
    })

    const { getPosts } = await import('@/lib/api/server')
    expect(getPosts).toHaveBeenLastCalledWith({
      searchParams: {
        topics: 'topic-1,topic-2',
        post_types: 'discussion',
        sort: 'hot',
        limit: 25,
      },
    })
  })

  it('preserves repeated legacy topics query params for bookmarked post list URLs', async () => {
    await PostListPage({
      config: mockConfig,
      searchParams: Promise.resolve({ topics: ['topic-1', 'topic-2'] }),
    })

    const { getPosts } = await import('@/lib/api/server')
    expect(getPosts).toHaveBeenLastCalledWith({
      searchParams: {
        topics: 'topic-1,topic-2',
        post_types: 'discussion',
        sort: 'hot',
        limit: 25,
      },
    })
  })
})
