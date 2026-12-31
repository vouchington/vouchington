import '@/test-helpers/i18n/mock-json-messages'
import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FollowedListsPage, { generateMetadata } from './page'

const get = vi.hoisted(() => vi.fn<VitestLooseMock>())
vi.mock(
  import('@/lib/api/server/instance'),
  () => ({ serverApi: { get } }) as unknown as typeof import('@/lib/api/server/instance'),
)
vi.mock(import('@/lib/auth/require-current-user'), () => ({
  requireCurrentUser: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/components/feed/feed-top-section'), () => ({ FeedTopSection: () => <header /> }))
vi.mock(import('@/components/lists/list-item-row'), () => ({
  ListItemRow: () => <span>Article</span>,
}))
vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), () => ({
  getResolvedUiLocale: async () => 'en' as const,
}))

describe('News Lists continuation', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    get.mockReset()
  })

  it('offers the raw cursor without claiming the feed is empty at the configured bound', async () => {
    vi.stubEnv('READER_EMPTY_PAGE_LIMIT', '2')
    get
      .mockResolvedValueOnce({ results: [], page_info: { has_next_page: true, end_cursor: 'a' } })
      .mockResolvedValueOnce({ results: [], page_info: { has_next_page: true, end_cursor: 'b' } })
    expect((await generateMetadata()).title).toBeTruthy()
    const { container } = render(await FollowedListsPage({ searchParams: Promise.resolve({}) }))
    expect(get).toHaveBeenCalledTimes(2)
    expect(screen.getByRole('link').getAttribute('href')).toBe('/feed/news/lists?after=b')
    expect(container.textContent).toBe('Load more')
  })

  it('shows the older article with list attribution when the reader continues', async () => {
    get.mockResolvedValueOnce({
      results: [{ id: 'i' }],
      list_items: { i: { list_id: 'l', list_name: 'Weekend', path: '/post/p' } },
      page_info: { has_next_page: false, end_cursor: null },
    })
    render(await FollowedListsPage({ searchParams: Promise.resolve({ after: 'b' }) }))
    expect(get).toHaveBeenCalledWith('/api/v1/lists/feed', { searchParams: { after: 'b' } })
    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'Weekend',
      'Article',
    ])
  })
})
