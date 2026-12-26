import { configure } from '@testing-library/react'
import type { ReactNode } from 'react'
import { vi } from 'vitest'

configure({ testIdAttribute: 'data-pw' })

const { mockGetDefaultTopicSubpage, mockGetTopic, mockNotFound, mockRedirect } = vi.hoisted(() => ({
  mockGetDefaultTopicSubpage: vi.fn<VitestLooseMock>(() => 'posts'),
  mockGetTopic: vi.fn<VitestLooseMock>(),
  mockNotFound: vi.fn<VitestLooseMock>(() => {
    throw new Error('notFound')
  }),
  mockRedirect: vi.fn<VitestLooseMock>(() => {
    throw new Error('redirect')
  }),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      notFound: mockNotFound,
      redirect: mockRedirect,
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(() => Promise.resolve(null)),
}))

vi.mock(import('@/components/admin/official-referral-links/official-referral-link-form'), () => ({
  OfficialReferralLinkForm: vi.fn<VitestLooseMock>(() => <div data-pw='official-form' />),
}))

vi.mock(import('@/lib/api/server'), () => ({
  getTopic: mockGetTopic,
  getPosts: vi.fn<typeof import('@/lib/api/server').getPosts>(),
  getPrioritizedReferralLinks: vi.fn<VitestLooseMock>(() => Promise.resolve({ results: [] })),
  getMyReferralLinks: vi.fn<VitestLooseMock>(() => Promise.resolve(null)),
  getReferralProgramValidationInfo: vi.fn<VitestLooseMock>(() => Promise.resolve(null)),
  getOfficialReferralLinks: vi.fn<VitestLooseMock>(() =>
    Promise.resolve({
      official_referral_links: [],
      page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
    }),
  ),
}))

vi.mock(import('@ts-shared/utils/topic-default-subpage'), () => ({
  getDefaultTopicSubpage: mockGetDefaultTopicSubpage,
}))

vi.mock(import('@/lib/seo/metadata'), () => ({
  createNoIndexMetadata: vi.fn<VitestLooseMock>(() => ({ noIndex: true })),
  createPageMetadata: vi.fn<VitestLooseMock>(() => ({})),
}))

vi.mock(import('@/lib/seo/topic-pages'), () => ({
  createTopicSectionMetadata: vi.fn<VitestLooseMock>(() => ({})),
  createTopicSectionStructuredData: vi.fn<VitestLooseMock>(() => ({
    topic: {},
    breadcrumbs: {},
  })),
  createTopicReviewSectionStructuredData: vi.fn<VitestLooseMock>(() => ({
    topic: {},
    breadcrumbs: {},
  })),
}))

vi.mock(import('@/lib/seo/posts-rss-url'), () => ({
  buildTopicPostsRssUrl: vi.fn<VitestLooseMock>(() => '/rss/posts'),
}))

vi.mock(
  import('@/components/topics/topic-route-layout'),
  () =>
    ({
      TopicRouteLayout: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/topics/topic-route-layout'),
)

vi.mock(
  import('@/components/seo/anonymous-structured-data-script'),
  () =>
    ({
      AnonymousStructuredDataScript: () => null,
    }) as unknown as typeof import('@/components/seo/anonymous-structured-data-script'),
)

vi.mock(
  import('@/components/topics/topic-posts-page'),
  () =>
    ({
      renderTopicPostsPage: () => <div data-pw='topic-posts-page' />,
    }) as unknown as typeof import('@/components/topics/topic-posts-page'),
)

vi.mock(
  import('@/components/topics/topic-reviews-page'),
  () =>
    ({
      renderTopicReviewsPage: vi.fn<() => React.ReactElement>(() => (
        <div data-pw='topic-reviews-page' />
      )),
    }) as unknown as typeof import('@/components/topics/topic-reviews-page'),
)

vi.mock(
  import('@/components/topics/topic-experiences-page'),
  () =>
    ({
      renderTopicExperiencesPage: () => <div data-pw='topic-experiences-page' />,
    }) as unknown as typeof import('@/components/topics/topic-experiences-page'),
)

vi.mock(
  import('@/components/topics/topic-latest-page'),
  () =>
    ({
      renderTopicLatestPage: ({ pathname }: { pathname: string }) => (
        <div
          data-pw='topic-latest-page'
          data-pathname={pathname}
        />
      ),
    }) as unknown as typeof import('@/components/topics/topic-latest-page'),
)

vi.mock(
  import('@/components/topics/topic-news-page'),
  () =>
    ({
      renderTopicNewsPage: vi.fn<(props: { pathname: string }) => React.ReactElement>(
        ({ pathname }: { pathname: string }) => (
          <div
            data-pw='topic-news-page'
            data-pathname={pathname}
          />
        ),
      ),
    }) as unknown as typeof import('@/components/topics/topic-news-page'),
)

vi.mock(
  import('@/components/referral-links/referral-link-form'),
  () =>
    ({
      ReferralLinkForm: () => null,
    }) as unknown as typeof import('@/components/referral-links/referral-link-form'),
)

vi.mock(
  import('@/components/referral-links/referral-link-list'),
  () =>
    ({
      ReferralLinkList: () => null,
    }) as unknown as typeof import('@/components/referral-links/referral-link-list'),
)

vi.mock(
  import('@/components/referral-links/referral-links-show-all'),
  () =>
    ({
      ReferralLinksShowAll: () => null,
    }) as unknown as typeof import('@/components/referral-links/referral-links-show-all'),
)

export { mockGetDefaultTopicSubpage, mockRedirect }
