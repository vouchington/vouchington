import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getPaginatedPage } from '@/lib/api/client'
import { MyLists } from '../my-lists'

vi.mock(import('@/lib/api/client'), () => ({
  getPaginatedPage: vi.fn<VitestLooseMock>(),
}))

function page(ids: string[], next: string | null) {
  return {
    results: ids.map(id => ({ __entity_type: 'list' as const, id })),
    lists: Object.fromEntries(ids.map(id => [id, { id, name: `List ${id}`, description: null }])),
    page_info: { has_next_page: next !== null, start_cursor: null, end_cursor: next },
  }
}

describe('MyLists', () => {
  beforeEach(() => vi.clearAllMocks())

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
