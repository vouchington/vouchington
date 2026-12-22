import { OpenedNewsArticle } from '@/components/news/opened-news-article'
import { StrictMode } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeRssFeedItem } from '@/test-helpers/api-responses/rss-feed-items'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { LocaleProvider } from '@/lib/i18n/ui-locale-context'
import { loadJsonMessages } from '@/lib/i18n/load-json-messages'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { NewsHistory } from './recently-viewed-aside'
import { projectNewsArticle } from './news-history'
import { NewsHistoryProvider, NewsHistorySlot } from './news-history-slot'

const { user, history, get, requestHeaders } = vi.hoisted(() => ({
  user: vi.fn<VitestLooseMock>(),
  history: vi.fn<VitestLooseMock>(),
  get: vi.fn<VitestLooseMock>(),
  requestHeaders: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: user }))
vi.mock(import('@/lib/api/server/rss-feed-items'), () => ({
  getUserRssFeedItemsCollection: history,
}))
vi.mock(import('@/lib/api/client/rss-feed-items'), () => ({ fetchViewedNews: get }))
vi.mock(import('next/headers'), () => ({ headers: requestHeaders }))
vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
const route = createNavMock()

const results = Array.from({ length: 6 }, (_, i) =>
  makeRssFeedItem({ id: String(i), data: { title: `Article ${i}` } }),
)

describe('Recently viewed news', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    route.reset()
    route.setPathname('/news')
    route.setSearchParams('q=coffee&rss_item=old')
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
    expect(get).toHaveBeenCalledExactlyOnceWith(5, expect.any(AbortSignal))
    expect(screen.queryByText('View all')).toBeNull()
    route.setSearchParams('q=coffee&rss_item=new&rss_item_nav=next')
    rerender(await page())
    expect(screen.getByText('Article 0')).toBeVisible()
    route.setSearchParams('q=coffee')
    rerender(await page())
    expect(get).toHaveBeenCalledTimes(1)
    route.setSearchParams('q=tea')
    get.mockResolvedValue({ results: [] })
    rerender(await page())
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2))
    expect(container).toBeEmptyDOMElement()
  })

  it('skips both reads under Global Privacy Control', async () => {
    vi.stubGlobal('navigator', { globalPrivacyControl: true })
    const opened = <OpenedNewsArticle article={projectNewsArticle(results[0]!)} />
    const { container, rerender } = render(
      <NewsHistoryProvider>
        {await NewsHistory()}
        {opened}
        <NewsHistorySlot />
      </NewsHistoryProvider>,
    )
    await Promise.resolve()
    user.mockResolvedValue({ id: 'reader' })
    requestHeaders.mockResolvedValue(new Headers({ 'sec-gpc': '1' }))
    rerender(
      <NewsHistoryProvider>
        {await NewsHistory()}
        {opened}
        <NewsHistorySlot />
      </NewsHistoryProvider>,
    )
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

  it.each([
    ['es', 'Vistos recientemente', 'Ver todo'],
    ['fr', 'Consultés récemment', 'Tout voir'],
    ['pt', 'Vistos recentemente', 'Ver tudo'],
  ] as const)('localizes the heading and history link in %s', async (locale, heading, link) => {
    mergeMessages(locale, await loadJsonMessages(locale))
    user.mockResolvedValue({ id: 'reader' })
    render(<LocaleProvider locale={locale}>{await NewsHistory({ inline: true })}</LocaleProvider>)
    expect(screen.getByText(heading)).toBeVisible()
    expect(screen.getByRole('link', { name: link })).toHaveAttribute(
      'href',
      '/my/news-items/viewed',
    )
  })

  it.each([true, false])(
    'moves opens to the front without another read (signed in: %s)',
    async signedIn => {
      if (signedIn) user.mockResolvedValue({ id: 'reader' })
      const publisher = await NewsHistory()
      function listing(index?: number) {
        return (
          <NewsHistoryProvider>
            {publisher}
            <NewsHistorySlot />
            {index !== undefined && (
              <OpenedNewsArticle article={projectNewsArticle(results[index]!)} />
            )}
          </NewsHistoryProvider>
        )
      }
      const { rerender } = render(listing())
      await screen.findByText('Article 0')
      for (const index of [5, 2, 5]) {
        route.setSearchParams(`q=coffee&rss_item=${index}`)
        rerender(listing(index))
      }
      route.setSearchParams('q=coffee')
      rerender(listing())
      expect(screen.getAllByText(/^Article /).map(node => node.textContent)).toEqual([
        'Article 5',
        'Article 2',
        'Article 0',
        'Article 1',
        'Article 3',
      ])
      expect(history).toHaveBeenCalledTimes(signedIn ? 1 : 0)
      expect(get).toHaveBeenCalledTimes(signedIn ? 0 : 1)
      route.setSearchParams('q=tea')
      rerender(listing())
      expect(screen.queryByText('Article 5')).toBeNull()
    },
  )

  it('keeps an open ahead of a late session reply', async () => {
    const pending = Promise.withResolvers<{ results: typeof results }>()
    get.mockReturnValue(pending.promise)
    render(
      <NewsHistoryProvider>
        {await NewsHistory()}
        <NewsHistorySlot />
        <OpenedNewsArticle article={projectNewsArticle(results[5]!)} />
      </NewsHistoryProvider>,
    )
    expect(screen.getByText('Article 5')).toBeVisible()
    await act(async () => pending.resolve({ results }))
    expect(screen.getAllByText(/^Article /).map(node => node.textContent)).toEqual([
      'Article 5',
      'Article 0',
      'Article 1',
      'Article 2',
      'Article 3',
    ])
    expect(get).toHaveBeenCalledTimes(1)
  })

  it.each([true, false])('shows the first open in an empty account (inline: %s)', async inline => {
    user.mockResolvedValue({ id: 'reader' })
    history.mockResolvedValue({ results: [] })
    const aside = await NewsHistory({ inline })
    function listing(open: boolean) {
      return (
        <NewsHistoryProvider>
          {aside}
          {!inline && <NewsHistorySlot />}
          {open && <OpenedNewsArticle article={projectNewsArticle(results[0]!)} />}
        </NewsHistoryProvider>
      )
    }
    const { container, rerender } = render(listing(false))
    expect(container).toBeEmptyDOMElement()
    rerender(listing(true))
    expect(screen.getByText('Article 0')).toBeVisible()
    expect(screen.getByText('View all')).toBeVisible()
    expect(history).toHaveBeenCalledTimes(1)
  })
})
