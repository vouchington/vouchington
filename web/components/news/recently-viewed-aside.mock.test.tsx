import { StrictMode } from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeRssFeedItem } from '@/test-helpers/api-responses/rss-feed-items'
import { NewsHistory } from './recently-viewed-aside'
import { NewsHistoryProvider, NewsHistorySlot } from './news-history-slot'

const { user, history, get, requestHeaders, route } = vi.hoisted(() => ({
  user: vi.fn<VitestLooseMock>(),
  history: vi.fn<VitestLooseMock>(),
  get: vi.fn<VitestLooseMock>(),
  requestHeaders: vi.fn<VitestLooseMock>(),
  route: vi.fn<() => string>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: user }))
vi.mock(import('@/lib/api/server/rss-feed-items'), () => ({
  getUserRssFeedItemsCollection: history,
}))
vi.mock(
  import('@/lib/api/client/instance'),
  () => ({ clientApi: { get } }) as unknown as typeof import('@/lib/api/client/instance'),
)
vi.mock(import('next/headers'), () => ({ headers: requestHeaders }))
vi.mock(import('next/navigation'), () => ({
  usePathname: () => '/news',
  useSearchParams: () =>
    new URLSearchParams(route()) as ReturnType<typeof import('next/navigation').useSearchParams>,
}))

const results = Array.from({ length: 6 }, (_, i) =>
  makeRssFeedItem({ id: String(i), data: { title: `Article ${i}` } }),
)

describe('Recently viewed news', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    route.mockReturnValue('q=coffee&rss_item=old')
    user.mockResolvedValue(null)
    requestHeaders.mockResolvedValue(new Headers())
    get.mockResolvedValue({ results })
    history.mockResolvedValue({ results })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function page() {
    return (
      <StrictMode>
        <NewsHistoryProvider>
          {await NewsHistory()}
          <NewsHistorySlot />
        </NewsHistoryProvider>
      </StrictMode>
    )
  }

  it('reads five account articles once and links directly to the modal and full history', async () => {
    user.mockResolvedValue({ id: 'reader' })
    render(await page())
    expect(history).toHaveBeenCalledExactlyOnceWith('reader', 'viewed', {
      limit: 5,
      mediaType: 'article',
    })
    expect(get).not.toHaveBeenCalled()
    expect(screen.getByText('Article 0').closest('a')).toHaveAttribute(
      'href',
      '/news?q=coffee&rss_item=0',
    )
    expect(screen.queryByText('Article 5')).toBeNull()
    expect(screen.getByText('View all')).toHaveAttribute('href', '/my/news-items/viewed')
  })

  it('reads the session after mount, once per navigation, and clears the list on empty', async () => {
    const initial = await page()
    expect(history).not.toHaveBeenCalled()
    expect(get).not.toHaveBeenCalled()
    const { container, rerender } = render(initial)
    await screen.findByText('Article 0')
    expect(get).toHaveBeenCalledExactlyOnceWith('/api/v1/users/me/rss-feed-items/viewed', {
      searchParams: { limit: 5, media_type: 'article' },
      signal: expect.any(AbortSignal),
    })
    expect(screen.queryByText('View all')).toBeNull()
    route.mockReturnValue('q=tea')
    get.mockResolvedValue({ results: [] })
    rerender(await page())
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    expect(container).toBeEmptyDOMElement()
  })

  it('skips both reads under Global Privacy Control', async () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true })
    const { container } = render(await page())
    await Promise.resolve()
    user.mockResolvedValue({ id: 'reader' })
    requestHeaders.mockResolvedValue(new Headers({ 'sec-gpc': '1' }))
    expect(await NewsHistory()).toBeNull()
    expect(get).not.toHaveBeenCalled()
    expect(history).not.toHaveBeenCalled()
    expect(container).toBeEmptyDOMElement()
  })

  it('renders the signed-in listing directly in the page aside without a client request', async () => {
    user.mockResolvedValue({ id: 'reader' })
    render(await NewsHistory({ inline: true }))
    expect(screen.getByText('Recently viewed')).toBeVisible()
    expect(screen.getByText('View all')).toBeVisible()
    expect(get).not.toHaveBeenCalled()
  })

  it('leaves no placeholder for an empty account', async () => {
    user.mockResolvedValue({ id: 'reader' })
    history.mockResolvedValue({ results: [] })
    expect(await NewsHistory()).toBeNull()
  })
})
