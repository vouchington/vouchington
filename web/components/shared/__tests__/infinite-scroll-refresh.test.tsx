import { act, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { setupInfiniteScrollObserverHarness } from '@/test-helpers/infinite-scroll-observer-harness'
import { InfiniteScroll } from '../infinite-scroll'

function clickLoadMore() {
  fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
}

function page(item: string, cursor = 'C') {
  return { items: [item], page_info: { has_next_page: true, end_cursor: cursor } }
}

const initial = page('original')

function List({
  loadPage,
  refreshCursor,
}: {
  loadPage: (cursor: string) => Promise<typeof initial>
  refreshCursor?: string
}) {
  const pagination = usePaginatedList(initial, '/items', {}, { loadPage })
  const handleLoadMore = pagination.loadMore
  function handleRefresh() {
    void pagination.refreshLoadedPages(async () => page('refreshed', refreshCursor))
  }
  return (
    <>
      <button
        type='button'
        onClick={handleRefresh}
      >
        Refresh
      </button>
      <InfiniteScroll
        itemCount={pagination.pages.length}
        hasNextPage={pagination.hasNextPage}
        endCursor={pagination.endCursor}
        resetKey={pagination.resetKey}
        loadingMore={pagination.loadingMore}
        onLoadMore={handleLoadMore}
        fetchError={pagination.fetchError}
        clearError={pagination.clearError}
      >
        {pagination.pages.map(p => (
          <div key={p.items[0]}>{p.items[0]}</div>
        ))}
      </InfiniteScroll>
    </>
  )
}

describe('InfiniteScroll in-place refresh', () => {
  const { rafCallbacks, flushRaf, triggerScroll, triggerIntersection } =
    setupInfiniteScrollObserverHarness()

  function intersect() {
    flushRaf()
    triggerScroll()
    act(() => triggerIntersection(true))
  }

  it.each(['button', 'intersection'])(
    'continues by %s while the discarded request is pending',
    async trigger => {
      const oldLoad = Promise.withResolvers<void>()
      const newLoad = Promise.withResolvers<void>()
      const load = vi
        .fn<() => Promise<void>>()
        .mockResolvedValue(undefined)
        .mockReturnValueOnce(oldLoad.promise)
        .mockReturnValueOnce(newLoad.promise)
      function list(loadingMore: boolean, endCursor = 'same') {
        return (
          <InfiniteScroll
            itemCount={1}
            hasNextPage
            endCursor={endCursor}
            resetKey='query'
            loadingMore={loadingMore}
            onLoadMore={load}
          >
            content
          </InfiniteScroll>
        )
      }
      const { rerender } = render(list(false))
      clickLoadMore()
      rerender(list(true))
      expect(load).toHaveBeenCalledOnce()
      rerender(list(false))
      if (trigger === 'button') clickLoadMore()
      else intersect()
      expect(load).toHaveBeenCalledTimes(2)

      await act(async () => oldLoad.resolve())
      clickLoadMore()
      intersect()
      expect(load).toHaveBeenCalledTimes(2)

      rerender(list(true))
      newLoad.resolve()
      rerender(list(false))
      await act(async () => newLoad.promise)
      intersect()
      clickLoadMore()
      expect(load).toHaveBeenCalledTimes(2)
      rerender(list(false, 'next'))
      intersect()
      expect(load).toHaveBeenCalledTimes(3)
    },
  )

  it.each(['button', 'intersection'])(
    'loads by %s after a refresh returns to a previously attempted cursor',
    async trigger => {
      const replay = Promise.withResolvers<typeof initial>()
      const discarded = Promise.withResolvers<typeof initial>()
      const loadPage = vi
        .fn<(cursor: string) => Promise<typeof initial>>()
        .mockResolvedValueOnce(page('second', 'D'))
        .mockReturnValueOnce(discarded.promise)
        // The refresh replays both loaded pages, ending at C again.
        .mockReturnValueOnce(replay.promise)
        .mockResolvedValue(page('current', 'C'))
      render(
        <List
          loadPage={loadPage}
          refreshCursor='B'
        />,
      )
      triggerScroll()
      clickLoadMore()
      expect(await screen.findByText('second')).toBeVisible()
      clickLoadMore()
      expect(loadPage.mock.calls).toEqual([['C'], ['D']])
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      })
      expect(loadPage.mock.calls).toEqual([['C'], ['D'], ['B']])

      // The replayed text can appear before the replacement observer's effect runs.
      await act(async () => replay.resolve(page('replayed', 'C')))
      expect(screen.getByText('replayed')).toBeVisible()
      expect(rafCallbacks.size).toBe(1)
      flushRaf()
      // Already at the bottom: deliver the first measurement without another scroll.
      if (trigger === 'button') clickLoadMore()
      else act(() => triggerIntersection(true))
      expect(loadPage.mock.calls).toEqual([['C'], ['D'], ['B'], ['C']])
      expect(await screen.findByText('current')).toBeVisible()
      await act(async () => discarded.resolve(page('stale', 'E')))
      expect(screen.queryByText('stale')).not.toBeInTheDocument()
      intersect()
      clickLoadMore()
      expect(loadPage).toHaveBeenCalledTimes(4)
    },
  )

  it('waits for a manual retry when a failed load clears loadingMore', async () => {
    const failed = Promise.withResolvers<typeof initial>()
    const loadPage = vi
      .fn<(cursor: string) => Promise<typeof initial>>()
      .mockReturnValueOnce(failed.promise)
      .mockResolvedValue(page('retried'))
    render(<List loadPage={loadPage} />)
    intersect()
    expect(loadPage).toHaveBeenCalledOnce()
    await act(async () => failed.reject(new Error('offline')))
    intersect()
    expect(loadPage).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('retried')).toBeVisible()
    expect(loadPage).toHaveBeenCalledTimes(2)
  })

  it('ignores a discarded load that settles before the next click', async () => {
    const oldLoad = Promise.withResolvers<typeof initial>()
    const loadPage = vi
      .fn<(cursor: string) => Promise<typeof initial>>()
      .mockReturnValueOnce(oldLoad.promise)
      .mockResolvedValue(page('current'))
    render(<List loadPage={loadPage} />)
    clickLoadMore()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('refreshed')).toBeVisible()
    await act(async () => oldLoad.resolve(page('stale')))
    clickLoadMore()
    expect(await screen.findByText('current')).toBeVisible()
    expect(loadPage).toHaveBeenCalledTimes(2)
  })

  it('discards the old page after refreshLoadedPages and guards the replacement cursor', async () => {
    const oldLoad = Promise.withResolvers<typeof initial>()
    const newLoad = Promise.withResolvers<typeof initial>()
    const loadPage = vi
      .fn<(cursor: string) => Promise<typeof initial>>()
      .mockReturnValueOnce(oldLoad.promise)
      .mockReturnValueOnce(newLoad.promise)
      .mockResolvedValue(page('duplicate'))
    render(<List loadPage={loadPage} />)
    clickLoadMore()
    expect(loadPage).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('refreshed')).toBeVisible()
    clickLoadMore()
    expect(loadPage).toHaveBeenCalledTimes(2)
    await act(async () => oldLoad.resolve(page('stale')))
    expect(screen.queryByText('stale')).not.toBeInTheDocument()
    await act(async () => newLoad.resolve(page('current')))
    expect(screen.getByText('current')).toBeVisible()
    intersect()
    clickLoadMore()
    expect(loadPage).toHaveBeenCalledTimes(2)
  })
})
