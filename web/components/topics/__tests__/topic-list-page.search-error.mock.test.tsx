import type { ComponentType, ReactNode } from 'react'
import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ApiError } from '@vouchington/api-client'
import { TopicListPage } from '../topic-list-page'
import { getTopics } from '@/lib/api/server'

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: vi.fn<VitestLooseMock>(async () => 'en'),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getTopics: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>().mockResolvedValue(null),
}))

vi.mock(import('@/components/page-with-aside'), () => ({
  PageWithAside: ({ children }: { children: ReactNode; aside?: ComponentType | ReactNode }) => (
    <div>{children}</div>
  ),
}))

vi.mock(
  import('@/components/asides/about-voucha-aside'),
  () =>
    ({
      AboutVouchaAside: () => null,
    }) as unknown as typeof import('@/components/asides/about-voucha-aside'),
)
vi.mock(
  import('@/components/asides/follow-topics-aside'),
  () =>
    ({
      FollowTopicsAside: () => null,
    }) as unknown as typeof import('@/components/asides/follow-topics-aside'),
)
vi.mock(
  import('@/components/asides/trending-topics-aside'),
  () =>
    ({
      TrendingTopicsAside: () => null,
    }) as unknown as typeof import('@/components/asides/trending-topics-aside'),
)
vi.mock(
  import('@/components/asides/recommended-topics-aside'),
  () =>
    ({
      RecommendedTopicsAside: () => null,
    }) as unknown as typeof import('@/components/asides/recommended-topics-aside'),
)
vi.mock(import('@/lib/navigation/intents'), () => ({
  getActiveIntent: vi.fn<VitestLooseMock>().mockReturnValue('topics'),
}))
vi.mock(import('@/lib/navigation/breadcrumbs'), () => ({
  buildBreadcrumbsForPath: vi.fn<VitestLooseMock>().mockReturnValue([]),
}))
vi.mock(import('@/components/asides/sequential-aside-suspense'), () => ({
  SequentialAsideSuspense: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock(import('@/components/topics/topic-filters'), () => ({
  TopicFilters: () => <div>topic filters</div>,
}))
vi.mock(import('@/components/topics/topic-list'), () => ({
  TopicList: () => <div>topic list</div>,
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
  Breadcrumbs: () => null,
}))
vi.mock(import('@/components/shared/page-header'), () => ({
  PageHeader: ({ title }: { title: string }) => <h1>{title}</h1>,
}))

describe('TopicListPage search errors', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the translated word-limit message when getTopics returns NAME_SEARCH_TOO_LONG', async () => {
    vi.mocked(getTopics).mockRejectedValueOnce(
      new ApiError('Search query must be 16 words or fewer', 422, {
        code: 'NAME_SEARCH_TOO_LONG',
        limit: 16,
      }),
    )

    render(
      await TopicListPage({
        config: {
          title: 'extracted.lib.routeConfigs.topics_e22820fc',
          description: 'extracted.lib.routeConfigs.browseProductsProgramsNewsSourcesAnd_dceb1c5c',
          pluralPath: 'topics',
          singularPath: 'topic',
        },
        searchParams: Promise.resolve({ q: 'a b c' }),
      }),
    )

    expect(screen.getByText('Use 16 words or fewer.')).toBeInTheDocument()
    expect(screen.queryByText('topic list')).toBeNull()
  })
})
