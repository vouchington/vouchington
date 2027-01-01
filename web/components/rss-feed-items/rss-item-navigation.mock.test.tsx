import { rssFeedItem } from '@/test-helpers/rss-feed-item-modal'
import type { RssFeedItemResponseBody } from '@/types/api-responses'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { useRssItemNavigation } from './rss-item-navigation-context'
import { RssItemNavigation } from './rss-item-navigation'
import { RssItemNavProvider } from '@/lib/rss-item-nav-provider'
import { publishBookmarkToggle } from '@/components/shared/bookmark-toggle-updates'
import onError from '@/lib/on-error'

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<() => string>(() => 'Could not load item'),
}))

const load = vi.hoisted(() =>
  vi.fn<typeof import('@/lib/api/client/rss-feed-items').fetchRssFeedItem>(),
)
vi.mock(import('@/lib/api/client/rss-feed-items'), () => ({ fetchRssFeedItem: load }))

const rendererLoaded = vi.hoisted(() => vi.fn<() => void>())
vi.mock(import('./stepped-rss-article'), () => {
  rendererLoaded()
  return {
    RssArticle: ({ response }) => (
      <>
        <p>{response.rss_feed_item.id}</p>
        <p>{response.bookmarks?.[response.rss_feed_item.id]?.save ? 'Saved' : 'Not saved'}</p>
        <Controls />
      </>
    ),
  }
})
const initialRendererLoads = rendererLoaded.mock.calls.length

function Controls() {
  const navigation = useRssItemNavigation()
  return (
    <>
      <button
        type='button'
        onClick={() => navigation.push('/news?rss_item=previous')}
      >
        Previous
      </button>
      <button
        type='button'
        onClick={() => navigation.push('/news')}
      >
        Close
      </button>
      {navigation.error}
    </>
  )
}

const article = (id: string, save = false): RssFeedItemResponseBody => ({
  rss_feed_item: { ...rssFeedItem, id },
  rss_feed_item_election: null,
  content_html: null,
  bookmarks: { [id]: { save } },
})

function openFromServer() {
  return render(
    <RssItemNavigation
      itemId='first'
      closeUrl='/news'
      initialResponse={article('first')}
    />,
  )
}

describe('RSS item navigation', () => {
  it('keeps the article renderer out of the initial navigation imports', () => {
    expect(initialRendererLoads).toBe(0)
  })

  it('ignores a late article after a newer step commits', async () => {
    const first = Promise.withResolvers<RssFeedItemResponseBody>()
    load.mockReset().mockReturnValueOnce(first.promise).mockResolvedValueOnce(article('newer'))
    openFromServer()
    await screen.findByText('Previous')
    fireEvent.click(screen.getByText('Previous'))
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('newer')).toBeVisible()
    await act(async () => {
      first.resolve(article('late'))
      await first.promise
    })
    expect(screen.getByText('newer')).toBeVisible()
  })

  it('keeps the current item after a failed previous request and closes locally', async () => {
    load.mockReset().mockRejectedValue(new Error('offline'))
    openFromServer()
    await screen.findByText('Previous')
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('Could not load item')).toBeVisible()
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByText('Previous')).toBeNull()
    expect(load).toHaveBeenCalledExactlyOnceWith('previous', expect.any(AbortSignal))
  })

  it('closes while a step that never commits is still pending', async () => {
    load.mockReset().mockReturnValue(new Promise(() => {}))
    openFromServer()
    await screen.findByText('Previous')
    fireEvent.click(screen.getByText('Previous'))
    fireEvent.click(screen.getByText('Close'))
    expect(screen.queryByText('Previous')).toBeNull()
  })

  it('keeps the item and allows another try after the API call times out', async () => {
    load.mockReset().mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'))
    openFromServer()
    await screen.findByText('Previous')
    fireEvent.click(screen.getByText('Previous'))
    expect(await screen.findByText('Could not load item')).toBeVisible()
    fireEvent.click(screen.getByText('Previous'))
    expect(load).toHaveBeenCalledTimes(2)
  })

  describe('with the articles of the list', () => {
    const listed = ['first', 'previous']
    const list = (children: ReactNode, saved = false) => (
      <RssItemNavProvider
        orderedItemIds={listed}
        getArticle={id => (listed.includes(id) ? article(id, saved) : undefined)}
      >
        {children}
      </RssItemNavProvider>
    )

    it('opens and steps without a request', async () => {
      load.mockReset()
      render(
        list(
          <RssItemNavigation
            itemId='first'
            closeUrl='/news'
          />,
        ),
      )
      expect(await screen.findByText('first')).toBeVisible()
      fireEvent.click(screen.getByText('Previous'))
      expect(screen.getByText('previous')).toBeVisible()
      expect(load).not.toHaveBeenCalled()
    })

    it('shows the card that was opened after an earlier deep link to another article', async () => {
      const route = (itemId: string) =>
        list(
          <RssItemNavigation
            itemId={itemId}
            closeUrl='/news'
            initialResponse={article('first')}
          />,
        )
      const view = render(route('first'))
      expect(await screen.findByText('first')).toBeVisible()
      view.rerender(route('previous'))
      expect(screen.getByText('previous')).toBeVisible()
      expect(screen.queryByText('first')).toBeNull()
    })

    it('reopens an article with what the reader saved since the list loaded', async () => {
      render(
        list(
          <RssItemNavigation
            itemId='first'
            closeUrl='/news'
            initialResponse={article('first')}
          />,
        ),
      )
      expect(await screen.findByText('Not saved')).toBeVisible()
      act(() =>
        publishBookmarkToggle({
          entityType: 'rss_feed_item',
          entityId: 'first',
          predicate: 'save',
          active: true,
        }),
      )
      expect(screen.getByText('Saved')).toBeVisible()
    })
  })

  it('loads an article that neither the server nor the list provided', async () => {
    load.mockReset().mockResolvedValue(article('elsewhere'))
    render(
      <RssItemNavigation
        itemId='elsewhere'
        closeUrl='/news'
      />,
    )
    expect(await screen.findByText('elsewhere')).toBeVisible()
    expect(load).toHaveBeenCalledExactlyOnceWith('elsewhere', expect.any(AbortSignal))
  })

  it('returns to the list when that article cannot be loaded', async () => {
    const originalUrl = window.location.href
    window.history.replaceState(null, '', '/news?rss_item=gone')
    load.mockReset().mockRejectedValue(new Error('gone'))
    const view = render(
      <RssItemNavigation
        itemId='gone'
        closeUrl='/news'
      />,
    )
    await waitFor(() => expect(window.location.search).toBe(''))
    expect(onError).toHaveBeenCalled()
    expect(view.container).toBeEmptyDOMElement()
    window.history.replaceState(null, '', originalUrl)
  })
})
