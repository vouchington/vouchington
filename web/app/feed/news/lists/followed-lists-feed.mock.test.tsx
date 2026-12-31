import '@/test-helpers/i18n/mock-json-messages'
import { getPaginatedPage } from '@/lib/api/client'
import onError from '@/lib/on-error'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ListsFeedResponseBody } from '@/types/api-responses'
import { FollowedListsFeed } from './followed-lists-feed'

vi.mock(import('@/lib/api/client'), () => ({
  getPaginatedPage: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/on-error'), () => ({ default: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/components/lists/list-item-row'), () => ({
  ListItemRow: ({ item }: { item: { entity_label: string | null } }) => (
    <span>{item.entity_label ?? 'item'}</span>
  ),
}))

function page(
  ids: string[],
  hasNextPage: boolean,
  endCursor: string | null,
): ListsFeedResponseBody {
  return {
    results: ids.map(id => ({ id })),
    list_items: Object.fromEntries(
      ids.map(id => [
        id,
        {
          id,
          entity_id: id,
          item_type: 'post',
          list_id: 'list-1',
          list_name: 'Weekend',
          path: `/post/${id}`,
          entity_label: id,
        },
      ]),
    ),
    page_info: { has_next_page: hasNextPage, end_cursor: endCursor, start_cursor: null },
  } as ListsFeedResponseBody
}

describe('FollowedListsFeed', () => {
  it('shows an entity once if its newest list entry disappears between pages', async () => {
    const older = page(['older'], false, null)
    older.list_items.older!.entity_id = 'first'
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(older)
    render(
      <FollowedListsFeed
        initialData={page(['first'], true, 'cursor-1')}
        maxPages={2}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('End of list')).toBeInTheDocument()
    expect(screen.getAllByText('Weekend')).toHaveLength(1)
  })

  it('reports a continuation error and retries from the same cursor', async () => {
    const failure = new Error('unavailable')
    vi.mocked(getPaginatedPage)
      .mockRejectedValueOnce(failure)
      .mockResolvedValueOnce(page(['second'], false, null))
    render(
      <FollowedListsFeed
        initialData={page(['first'], true, 'cursor-1')}
        maxPages={2}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    const retry = await screen.findByRole('button', { name: 'Retry' })
    expect(onError).toHaveBeenCalledWith(failure, { fallback: expect.any(String) })
    fireEvent.click(retry)
    expect(await screen.findByText('second')).toBeInTheDocument()
    expect(getPaginatedPage).toHaveBeenLastCalledWith('/api/v1/lists/feed', { after: 'cursor-1' })
  })

  it('appends visible items and keeps the prior row when continuation reaches the end', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page(['second'], false, null))

    render(
      <FollowedListsFeed
        initialData={page(['first'], true, 'cursor-1')}
        maxPages={2}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))

    expect(await screen.findByText('second')).toBeInTheDocument()
    expect(screen.getByText('first')).toBeInTheDocument()
    expect(screen.getByText('End of list')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Lists' })).toHaveAttribute('href', '/feed/news/lists')
    expect(getPaginatedPage).toHaveBeenCalledTimes(1)
  })

  it('bounds empty continuation requests to the explicit server window', async () => {
    vi.mocked(getPaginatedPage)
      .mockResolvedValueOnce(page([], true, 'cursor-2'))
      .mockResolvedValueOnce(page([], true, 'cursor-3'))

    render(
      <FollowedListsFeed
        initialData={page(['first'], true, 'cursor-1')}
        maxPages={2}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))

    await waitFor(() => expect(getPaginatedPage).toHaveBeenCalledTimes(2))
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument()
    expect(getPaginatedPage).toHaveBeenNthCalledWith(1, '/api/v1/lists/feed', {
      after: 'cursor-1',
    })
    expect(getPaginatedPage).toHaveBeenNthCalledWith(2, '/api/v1/lists/feed', {
      after: 'cursor-2',
    })
    expect(screen.getByText('first')).toBeInTheDocument()
  })

  it('shows only the end message after an empty manual continuation', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page([], false, null))

    render(
      <FollowedListsFeed
        initialData={page([], true, 'cursor-1')}
        maxPages={2}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))

    expect(await screen.findByText('End of list')).toBeInTheDocument()
    expect(screen.queryByText('No items yet')).toBeNull()
  })

  it('keeps visible rows when the last continuation is empty', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page([], false, null))
    render(
      <FollowedListsFeed
        initialData={page(['first'], true, 'cursor-1')}
        maxPages={2}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('End of list')).toBeInTheDocument()
    expect(screen.getByText('first')).toBeInTheDocument()
    expect(screen.queryByText('No items yet')).toBeNull()
  })

  it('ignores failed requests from a previous reader', async () => {
    const pending = Promise.withResolvers<ListsFeedResponseBody>()
    vi.mocked(getPaginatedPage).mockReturnValueOnce(pending.promise)
    const { rerender } = render(
      <FollowedListsFeed
        initialData={page(['old'], true, 'cursor')}
        maxPages={2}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    rerender(
      <FollowedListsFeed
        initialData={page(['fresh'], false, null)}
        maxPages={2}
      />,
    )
    await act(async () => pending.reject(new Error('previous session')))
    expect(onError).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ignores a pending continuation when refreshed server data changes', async () => {
    const pending = Promise.withResolvers<ListsFeedResponseBody>()
    vi.mocked(getPaginatedPage).mockReturnValueOnce(pending.promise)
    const { rerender } = render(
      <FollowedListsFeed
        initialData={page(['old'], true, 'cursor-1')}
        maxPages={2}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    rerender(
      <FollowedListsFeed
        initialData={page(['fresh'], false, null)}
        maxPages={2}
      />,
    )

    await act(async () => pending.resolve(page(['stale'], false, null)))
    expect(screen.getByText('fresh')).toBeInTheDocument()
    expect(screen.queryByText('stale')).toBeNull()
    expect(screen.queryByText('old')).toBeNull()
  })
})
