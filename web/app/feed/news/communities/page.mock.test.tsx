import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import FeedNewsCommunitiesPage from './page'

const { mockFeedNewsListPage } = vi.hoisted(() => ({
  mockFeedNewsListPage: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/components/feed/feed-news-list-page'), () => ({
  FeedNewsListPage: mockFeedNewsListPage,
}))

describe('FeedNewsCommunitiesPage', () => {
  it('keeps the search and reading mode when opening the community news feed', async () => {
    const searchParams = { q: 'travel', reading: 'inline' }
    mockFeedNewsListPage.mockReturnValueOnce(<div>Community articles</div>)
    render(await FeedNewsCommunitiesPage({ searchParams: Promise.resolve(searchParams) }))

    expect(screen.getByText('Community articles')).toBeVisible()
    expect(mockFeedNewsListPage.mock.calls[0]?.[0]).toMatchObject({
      config: { feedType: 'follow_communities', path: '/feed/news/communities' },
      searchParams,
    })
  })
})
