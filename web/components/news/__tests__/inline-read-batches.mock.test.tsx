import '@/test-helpers/i18n/mock-json-messages'
import '@/test-helpers/components/news/card-menu-mocks.mock-support'
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bookmarkEntity,
  markRssItemsRead,
  PartialReadBatchError,
  unbookmarkEntity,
} from '@/lib/api/client/bookmarks'
import { ContentLimitsContext } from '@/components/content-limits/content-limits-context'
import { AuthContext } from '@/lib/auth/context'
import type { ContentLimitsResponse } from '@/lib/content-limits'
import onError from '@/lib/on-error'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'
import { saveInlineReadBatch } from '@/components/shared/read-bookmark-updates'
import { makeRssFeedItem } from '@/test-helpers/api-responses'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'
import { InlineNewsItem } from '../inline-news-item'
import { useInlineReadBatches } from '../use-inline-read-batches'

vi.mock(import('@/lib/api/client/bookmarks'), async load => ({
  ...(await load()),
  markRssItemsRead: vi.fn<typeof markRssItemsRead>(),
  bookmarkEntity: vi.fn<typeof bookmarkEntity>(),
  unbookmarkEntity: vi.fn<typeof unbookmarkEntity>(),
}))
vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<typeof onError>() }))
vi.mock(import('../news-item-actions'), () => ({
  NewsItemActions: ({ readAction }) => <div>{readAction}</div>,
}))
vi.mock(import('../news-item-header'), () => ({ NewsItemHeader: () => <div /> }))
vi.mock(import('@/components/rss-feed-items/rss-article-content'), () => ({
  RssArticleContent: () => <div />,
}))

const viewer = {
  currentUser: { id: 'alice', roles: [], account_type: null },
  isAuthenticated: true,
}

function useReader(initialRead = true) {
  const batches = useInlineReadBatches('alice', 2)
  const copy = useReadBookmark('rss_feed_item', 'a', initialRead)
  return { ...batches, ...copy }
}

describe('inline read delivery', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('starts the entire backlog on pagehide even while a prior request is blocked', async () => {
    const first = Promise.withResolvers<string[]>()
    const save = vi.mocked(markRssItemsRead)
    save.mockResolvedValue([]).mockReturnValueOnce(first.promise)
    const { result, unmount } = renderHook(() => useInlineReadBatches('alice', 2))
    for (const id of ['a', 'b', 'c', 'd', 'e']) result.current.enqueue(id)
    expect(save).toHaveBeenCalledExactlyOnceWith(['a', 'b'], 'alice')
    window.dispatchEvent(new Event('pagehide'))
    expect(save).toHaveBeenNthCalledWith(2, ['c', 'd'], 'alice')
    expect(save).toHaveBeenNthCalledWith(3, ['e'], 'alice')
    unmount()
    first.resolve(['a', 'b'])
    await first.promise
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('reports a failed single read after unmount without a toast', async () => {
    const failure = new Error('offline')
    vi.mocked(bookmarkEntity).mockRejectedValueOnce(failure)
    const { result, unmount } = renderHook(() => useReadBookmark('post', 'post-1', false), {
      wrapper: ({ children }) => <AuthContext value={viewer}>{children}</AuthContext>,
    })
    const write = result.current.setRead(true)
    unmount()
    await write
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      failure,
      expect.objectContaining({ display: 'inline' }),
    )
  })

  it('reports a failed batch after switching accounts without a toast', async () => {
    const request = Promise.withResolvers<string[]>()
    vi.mocked(markRssItemsRead).mockReturnValueOnce(request.promise)
    const { result, rerender } = renderHook((id: string) => useInlineReadBatches(id), {
      initialProps: 'alice',
    })
    result.current.enqueue('old')
    rerender('bob')
    const failure = new Error('offline')
    await act(async () => request.reject(failure))
    expect(onError).toHaveBeenCalledExactlyOnceWith(
      failure,
      expect.objectContaining({ display: 'inline' }),
    )
  })

  it('flushes a delayed write for the old viewer on account change and does not replay it', async () => {
    vi.useFakeTimers()
    vi.mocked(markRssItemsRead).mockResolvedValue(['a'])
    const { result, rerender, unmount } = renderHook(
      (viewerId: string) => useInlineReadBatches(viewerId),
      { initialProps: 'alice' },
    )
    result.current.enqueue('a')
    rerender('bob')
    expect(markRssItemsRead).toHaveBeenCalledExactlyOnceWith(['a'], 'alice')
    await act(async () => vi.advanceTimersByTimeAsync(250))
    expect(result.current.marked.size).toBe(0)
    result.current.enqueue('b')
    unmount()
    expect(markRssItemsRead).toHaveBeenLastCalledWith(['b'], 'bob')
  })

  it('takes the batch size and delay from the reader settings', async () => {
    vi.useFakeTimers()
    vi.mocked(markRssItemsRead).mockResolvedValue([])
    const reader = { ...DEFAULT_READER_LIMITS, read_batch_size: 3, read_delay_ms: 50 }
    const { result } = renderHook(() => useInlineReadBatches('carol'), {
      wrapper: ({ children }) => (
        <ContentLimitsContext value={{ reader } as ContentLimitsResponse}>
          {children}
        </ContentLimitsContext>
      ),
    })
    result.current.enqueue('q')
    await act(async () => vi.advanceTimersByTimeAsync(49))
    expect(markRssItemsRead).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTimeAsync(1))
    expect(markRssItemsRead).toHaveBeenCalledExactlyOnceWith(['q'], 'carol')
    for (const id of ['r', 's', 't']) result.current.enqueue(id)
    expect(markRssItemsRead).toHaveBeenLastCalledWith(['r', 's', 't'], 'carol')
  })

  it('keeps a manual unread choice until the reader opens the item again', async () => {
    vi.useFakeTimers()
    vi.mocked(unbookmarkEntity).mockResolvedValue(undefined)
    const { result } = renderHook(() => useReader(), {
      wrapper: ({ children }) => <AuthContext value={viewer}>{children}</AuthContext>,
    })
    result.current.enqueue('a')
    await act(() => result.current.setRead(false))
    result.current.enqueue('a')
    await act(async () => vi.advanceTimersByTimeAsync(250))
    expect(markRssItemsRead).not.toHaveBeenCalled()
    expect(result.current.manuallyUnread).toBe(true)
    await act(() => result.current.setRead(true))
    expect(bookmarkEntity).toHaveBeenCalledExactlyOnceWith('rss_feed_item', 'a', 'read')
    expect(result.current.manuallyUnread).toBe(false)
    expect(result.current.read).toBe(true)
    expect(result.current.marked.has('a')).toBe(true)
  })

  it('checks the original viewer when opening an article waits behind a batch', async () => {
    const first = Promise.withResolvers<string[]>()
    vi.mocked(markRssItemsRead).mockReturnValueOnce(first.promise)
    const { result } = renderHook(() => useReader(false), {
      wrapper: ({ children }) => <AuthContext value={viewer}>{children}</AuthContext>,
    })
    const batch = saveInlineReadBatch('alice', ['a'])
    const opening = result.current.setRead(true)
    expect(bookmarkEntity).not.toHaveBeenCalled()
    await act(async () => {
      first.resolve(['a'])
      await Promise.all([batch, opening])
    })
    expect(bookmarkEntity).toHaveBeenCalledExactlyOnceWith('rss_feed_item', 'a', 'read', 'alice')
  })

  it('orders a manual clear after a previous keepalive write even across unmount', async () => {
    const first = Promise.withResolvers<string[]>()
    vi.mocked(markRssItemsRead).mockReturnValueOnce(first.promise)
    vi.mocked(unbookmarkEntity).mockResolvedValue(undefined)
    const list = renderHook(() => useInlineReadBatches('alice'))
    list.result.current.enqueue('a')
    list.unmount()
    const { result } = renderHook(() => useReader(), {
      wrapper: ({ children }) => <AuthContext value={viewer}>{children}</AuthContext>,
    })
    const clear = result.current.setRead(false)
    expect(unbookmarkEntity).not.toHaveBeenCalled()
    await act(async () => {
      first.resolve(['a'])
      await clear
    })
    expect(unbookmarkEntity).toHaveBeenCalledExactlyOnceWith('rss_feed_item', 'a', 'read', 'alice')
    expect(result.current.read).toBe(false)
    expect(result.current.marked.has('a')).toBe(false)
    expect(result.current.manuallyUnread).toBe(true)
  })

  it.each([false, true])(
    'stops observing after acknowledgement and respects focus moved during Mark unread (%s)',
    async moved => {
      const item = makeRssFeedItem({
        id: 'article',
        url: { id: 'url', url: 'https://example.org/article' },
      })
      const row = {
        id: item.id,
        __entity_type: 'rss_feed_item' as const,
        published_at: item.published_at,
        story_id: null,
      }
      const page = projectMediaListing({
        results: [row],
        rss_feed_items: { [item.id]: item },
        rss_feed_item_elections: {},
        page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
      })
      const detach = vi.fn<() => void>()
      const observeEnd = vi.fn<(id: string, target: Element) => () => void>(() => detach)
      vi.mocked(markRssItemsRead).mockResolvedValueOnce([item.id])
      const clear = Promise.withResolvers<void>()
      vi.mocked(unbookmarkEntity).mockReturnValueOnce(clear.promise)
      const article = (
        <InlineNewsItem
          page={page}
          result={row}
          marked={false}
          observeEnd={observeEnd}
        />
      )
      const suspended = { ...viewer, currentUser: { ...viewer.currentUser, isSuspended: true } }
      const view = render(<AuthContext value={suspended}>{article}</AuthContext>)
      expect(observeEnd).not.toHaveBeenCalled()
      view.rerender(<AuthContext value={viewer}>{article}</AuthContext>)
      expect(observeEnd).toHaveBeenCalledOnce()
      await act(() => saveInlineReadBatch('alice', [item.id]))
      expect(detach).toHaveBeenCalledOnce()
      const button = screen.getByRole('button', { name: 'Mark unread' })
      button.focus()
      fireEvent.click(button)
      expect(button).toBeDisabled()
      // Disabling the focused button can move focus to the document before removal.
      button.blur()
      const target = moved ? screen.getByRole('link') : screen.getByRole('article')
      if (moved) target.focus()
      await act(async () => clear.resolve())
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Mark unread' })).toBeNull())
      await waitFor(() => expect(target).toHaveFocus())
      expect(observeEnd).toHaveBeenCalledOnce()
    },
  )

  it('updates every copy only for confirmed items when one split request fails', async () => {
    vi.mocked(markRssItemsRead).mockRejectedValueOnce(
      new PartialReadBatchError(['a'], new Error('offline')),
    )
    const { result } = renderHook(() => useReader(false), {
      wrapper: ({ children }) => <AuthContext value={viewer}>{children}</AuthContext>,
    })
    await act(async () => {
      result.current.enqueue('a')
      result.current.enqueue('b')
    })
    expect(result.current.read).toBe(true)
    expect([...result.current.marked]).toEqual(['a'])
    expect(onError).toHaveBeenCalledOnce()
  })
})
