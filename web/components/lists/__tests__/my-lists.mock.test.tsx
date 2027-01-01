import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPaginatedPage } from '@/lib/api/client'
import { unbookmarkEntity } from '@/lib/api/client/bookmarks'
import onError, { onSuccess } from '@/lib/on-error'
import { MyLists } from '../my-lists'

vi.mock(import('@/lib/api/client'), () => ({
  getPaginatedPage: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/bookmarks'), () => ({
  unbookmarkEntity: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: vi.fn<VitestLooseMock>(),
}))

function page(ids: string[], next: string | null, unavailable: string[] = []) {
  return {
    unavailable_list_ids: unavailable,
    results: ids.map(id => ({ __entity_type: 'list' as const, id })),
    lists: Object.fromEntries(ids.map(id => [id, { id, name: `List ${id}`, description: null }])),
    page_info: { has_next_page: next !== null, start_cursor: null, end_cursor: next },
  }
}

describe('MyLists', () => {
  beforeEach(() => vi.clearAllMocks())

  it('removes only the chosen unavailable follow and restores keyboard focus', async () => {
    render(
      <MyLists
        initialData={page([], null)}
        followedData={page([], null, ['secret-a', 'secret-b'])}
      />,
    )
    const first = screen.getByRole('button', { name: 'Unfollow unavailable list 1' })
    const second = screen.getByRole('button', { name: 'Unfollow unavailable list 2' })
    expect(screen.queryByRole('link')).toBeNull()
    expect(document.body.innerHTML).not.toContain('secret-')
    first.focus()
    fireEvent.click(first)
    expect(unbookmarkEntity).toHaveBeenCalledExactlyOnceWith('list', 'secret-a', 'follow')
    await waitFor(() => expect(second).toHaveFocus())
    expect(onSuccess).toHaveBeenCalledExactlyOnceWith('Updated')
    fireEvent.click(second)
    expect(unbookmarkEntity).toHaveBeenLastCalledWith('list', 'secret-b', 'follow')
    expect(await screen.findByText('You have no lists yet.')).toBeVisible()
    expect(document.activeElement).toHaveAttribute('data-focus-list-end')
  })

  it('keeps the unavailable follow on failure and preserves loaded public pages on retry', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page(['visible'], null))
    const error = new Error('secret-id')
    vi.mocked(unbookmarkEntity).mockRejectedValueOnce(error)
    render(
      <MyLists
        initialData={page([], null)}
        followedData={page([], 'next', ['secret-id'])}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByRole('link', { name: 'List visible' })
    const button = screen.getByRole('button', { name: 'Unfollow unavailable list 1' })
    button.focus()
    fireEvent.click(button)
    await waitFor(() =>
      expect(onError).toHaveBeenCalledExactlyOnceWith(error, { fallback: 'Something went wrong' }),
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onSuccess).not.toHaveBeenCalled()
    expect(button).toHaveFocus()
    fireEvent.click(button)
    await waitFor(() => expect(button).not.toBeInTheDocument())
    expect(screen.getByRole('link', { name: 'List visible' })).toBeVisible()
    // The focus moves in an effect, which can run after the button has gone.
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Lists you follow' })).toHaveFocus(),
    )
  })

  it('keeps removals while loading unavailable follows from later pages', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page([], null, ['secret-a', 'secret-b']))
    render(
      <MyLists
        initialData={page([], null)}
        followedData={page([], 'next', ['secret-a'])}
      />,
    )
    const first = screen.getByRole('button', { name: 'Unfollow unavailable list 1' })
    fireEvent.click(first)
    await waitFor(() => expect(first).not.toBeInTheDocument())
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    const second = await screen.findByRole('button', { name: 'Unfollow unavailable list 2' })
    expect(screen.queryByRole('button', { name: 'Unfollow unavailable list 1' })).toBeNull()
    fireEvent.click(second)
    expect(unbookmarkEntity).toHaveBeenLastCalledWith('list', 'secret-b', 'follow')
    expect(await screen.findByText('You have no lists yet.')).toBeVisible()
  })

  it('loads older lists after the first page, each one once', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page(['b', 'c'], null))
    render(
      <MyLists
        initialData={page(['a', 'b'], 'cursor-1')}
        followedData={page([], null)}
      />,
    )

    screen.getByRole('button', { name: 'Load more' }).click()

    expect(await screen.findByRole('link', { name: 'List c' })).toHaveAttribute('href', '/list/c')
    expect(getPaginatedPage).toHaveBeenCalledExactlyOnceWith('/api/v1/lists', {
      after: 'cursor-1',
    })
    expect(screen.getAllByRole('link').map(link => link.textContent)).toStrictEqual([
      'List a',
      'List b',
      'List c',
    ])
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull()
  })

  it('heads own lists only when followed lists are shown above them', () => {
    const { unmount } = render(
      <MyLists
        initialData={page(['own'], null)}
        followedData={page(['followed'], null)}
      />,
    )
    expect(screen.getByRole('region', { name: 'Your lists' })).toHaveTextContent('List own')
    expect(screen.getByRole('region', { name: 'Lists you follow' })).toHaveTextContent(
      'List followed',
    )
    unmount()

    render(
      <MyLists
        initialData={page(['own'], null)}
        followedData={page([], null)}
      />,
    )
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('region')).toBeNull()
  })

  it('says so when there are no lists', () => {
    render(
      <MyLists
        initialData={page([], null)}
        followedData={page([], null)}
      />,
    )
    expect(screen.getByText('You have no lists yet.')).toBeInTheDocument()
  })

  it('loads followed lists past the first page and moves focus after continuation', async () => {
    vi.mocked(getPaginatedPage).mockResolvedValueOnce(page(['followed-2'], null))
    render(
      <MyLists
        initialData={page([], null)}
        followedData={page(['followed-1'], 'followed-cursor')}
      />,
    )

    const button = screen.getByRole('button', { name: 'Load more' })
    button.focus()
    button.click()

    expect(await screen.findByRole('link', { name: 'List followed-2' })).toHaveAttribute(
      'href',
      '/list/followed-2',
    )
    expect(screen.getByRole('link', { name: 'List followed-1' })).toBeVisible()
    expect(getPaginatedPage).toHaveBeenCalledExactlyOnceWith('/api/v1/lists/following', {
      after: 'followed-cursor',
    })
    expect(document.activeElement).toHaveAttribute('data-focus-list-end')
  })
})
