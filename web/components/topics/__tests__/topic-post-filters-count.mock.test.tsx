import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { renderTopicExperiencesPage } from '../topic-experiences-page'
import { renderTopicPostsPage } from '../topic-posts-page'
import { renderTopicReviewsPage } from '../topic-reviews-page'

const { mockGetCurrentUser } = vi.hoisted(() => ({
  mockGetCurrentUser: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: mockGetCurrentUser }))
vi.mock(
  import('@/lib/api/server'),
  () =>
    ({
      getPosts: () =>
        Promise.resolve({
          results: [],
          page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
          posts: {},
          posts_metrics: {},
          markdown_to_html: {},
        }),
      getTopicExperienceSummary: () => Promise.resolve({ outcome_counts: {}, free_form_count: 0 }),
    }) as unknown as typeof import('@/lib/api/server'),
)
vi.mock(
  import('@/components/posts/post-list'),
  () => ({ PostList: () => null }) as unknown as typeof import('@/components/posts/post-list'),
)

const mockNav = createNavMock()
const pages = [
  ['posts', renderTopicPostsPage],
  ['reviews', renderTopicReviewsPage],
  ['experiences', renderTopicExperiencesPage],
] as const

describe('the filter count on topic post lists', () => {
  beforeEach(() => {
    mockNav.reset()
    mockGetCurrentUser.mockReset()
    mockGetCurrentUser.mockResolvedValue(null)
  })

  it.each(pages)('counts a chosen sort on the %s page', async (_name, renderPage) => {
    mockNav.setSearchParams('sort=hot')
    render(await renderPage({ id: 'topic-1', slug: 'topic', searchParams: { sort: 'hot' } }))
    expect(screen.getByRole('button', { name: 'Filters 1' })).toBeInTheDocument()
  })

  it.each(pages)('does not count the default sort on the %s page', async (_name, renderPage) => {
    render(await renderPage({ id: 'topic-1', slug: 'topic', searchParams: {} }))
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument()
  })

  it("does not count a member's own default sort", async () => {
    mockGetCurrentUser.mockResolvedValue({ id: 'user-1', roles: [] })
    render(await renderTopicPostsPage({ id: 'topic-1', searchParams: {} }))
    expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument()
  })
})
