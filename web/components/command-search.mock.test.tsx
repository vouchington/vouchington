import * as events from '@/lib/api/client/events'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { CommandSearch } from './command-search'

vi.mock(import('next/navigation'), () => navMockModule)

// getFeatureFlagSnapshot is imported after the mock so vi.mocked() can spy on it
vi.mock(import('@/lib/feature-flags/cookies'), () => ({
  getFeatureFlagOverrides: vi.fn<() => Record<string, boolean>>().mockReturnValue({}),
  getFeatureFlagServerSnapshot: vi.fn<() => Record<string, boolean>>().mockReturnValue({}),
  getFeatureFlagSnapshot: vi.fn<() => Record<string, boolean>>().mockReturnValue({}),
}))

const { mockSearchByTab } = vi.hoisted(() => ({
  mockSearchByTab: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('./command-search-data'), async importOriginal => {
  const original = await importOriginal<typeof import('./command-search-data')>()
  return { ...original, searchByTab: mockSearchByTab }
})

vi.mock(import('@/lib/api/client/search'), () => ({
  fetchCombinedSearch: vi.fn<VitestLooseMock>().mockResolvedValue({
    topics: [],
    posts: [],
    news: [],
    domains: [],
    communities: [],
    people: [],
    sources: [],
    lists: [],
    fediverse: [],
  }),
}))

vi.mock(import('@/lib/api/client/fediverse'), () => ({
  fetchFediverseSearch: vi.fn<VitestLooseMock>().mockResolvedValue({
    buckets: [
      {
        provider: 'peertube',
        status: 'ok',
        items: [
          {
            id: 'fediverse-1',
            provider: 'peertube',
            result_type: 'video',
            external_url: 'https://videos.example/watch/1',
            title: 'Test Video',
            source_hostname: 'videos.example',
          },
        ],
      },
    ],
  }),
}))

import { getFeatureFlagSnapshot } from '@/lib/feature-flags/cookies'
import { fetchCombinedSearch } from '@/lib/api/client/search'
import { fetchFediverseSearch } from '@/lib/api/client/fediverse'

const mockGetFeatureFlagSnapshot = vi.mocked(getFeatureFlagSnapshot)
const mockFetchCombinedSearch = vi.mocked(fetchCombinedSearch)
const mockFetchFediverseSearch = vi.mocked(fetchFediverseSearch)
const { push } = createNavMock()

function renderSearch() {
  return render(
    <CommandSearch
      open
      onOpenChange={vi.fn<(open: boolean) => void>()}
      onOpenShortcuts={vi.fn<() => void>()}
      isAdmin={false}
      isAuthenticated={false}
    />,
  )
}

describe('CommandSearch', () => {
  it('renders the type filter as a named control group', () => {
    renderSearch()
    expect(screen.getByRole('group', { name: 'Filter by type' })).toBeInTheDocument()
  })

  it('renders Communities tab button', () => {
    renderSearch()
    expect(screen.getByRole('button', { name: 'Communities' })).toBeInTheDocument()
  })

  it('records tab changes only when arrows cross a text boundary', async () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    renderSearch()
    const input = screen.getByRole<HTMLInputElement>('combobox')
    const topics = screen.getByRole('button', { name: 'Topics' })
    act(() => topics.focus())
    fireEvent.keyDown(topics, { key: 'k', ctrlKey: true })
    expect(input).toHaveFocus()
    fireEvent.change(input, { target: { value: 'zxyq' } })
    input.setSelectionRange(1, 2)
    fireEvent.keyDown(input, { key: 'ArrowRight' })
    input.setSelectionRange(1, 1)
    fireEvent.keyDown(input, { key: 'ArrowLeft' })
    fireEvent.keyDown(input, { key: 'ArrowRight' })
    input.setSelectionRange(4, 4)
    fireEvent.keyDown(input, { key: 'ArrowRight', isComposing: true })
    fireEvent.keyDown(input, { key: 'ArrowRight', shiftKey: true })
    expect(queue).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.keyDown(input, { key: 'ArrowRight' })
    })
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'filter',
      search_kind: 'command',
      filter_name: 'tab',
      filter_value: 'topics',
    })
    expect(screen.getByRole('button', { name: 'Topics' })).toHaveAttribute('aria-pressed', 'true')
    const current = screen.getByRole<HTMLInputElement>('combobox')
    current.setSelectionRange(0, 0)
    await act(async () => {
      fireEvent.keyDown(current, { key: 'ArrowLeft' })
    })
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(queue.mock.calls).toEqual(
      ['topics', 'all'].map(filter_value => [
        { type: 'filter', search_kind: 'command', filter_name: 'tab', filter_value },
      ]),
    )
  })

  it('moves between the filters with the arrow keys and wraps around', () => {
    renderSearch()
    const filters = within(screen.getByRole('group', { name: 'Filter by type' })).getAllByRole(
      'button',
    )
    const last = filters.length - 1
    act(() => filters[0]!.focus())

    fireEvent.keyDown(filters[0]!, { key: 'ArrowRight' })
    expect(filters[1]).toHaveFocus()
    fireEvent.keyDown(filters[1]!, { key: 'ArrowLeft' })
    expect(filters[0]).toHaveFocus()
    fireEvent.keyDown(filters[0]!, { key: 'ArrowLeft' })
    expect(filters[last]).toHaveFocus()
    fireEvent.keyDown(filters[last]!, { key: 'ArrowRight' })
    expect(filters[0]).toHaveFocus()
  })

  it.each(['Communities', 'Keyboard shortcuts'])('leaves Enter to the focused %s button', name => {
    renderSearch()
    const button = screen.getByRole('button', { name })
    act(() => button.focus())
    // fireEvent returns false when a handler cancelled the key, which stops the browser's click.
    expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true)
  })

  describe('search effect', () => {
    beforeEach(() => {
      vi.useFakeTimers()
      vi.clearAllMocks()
      mockGetFeatureFlagSnapshot.mockReturnValue({})
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('does not queue search text when typing triggers a combined request', async () => {
      using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
      renderSearch()

      const input = screen.getByRole('combobox')
      fireEvent.change(input, { target: { value: 'hello' } })

      await act(async () => {
        vi.advanceTimersByTime(350)
        await Promise.resolve()
      })

      expect(mockFetchCombinedSearch).toHaveBeenCalled()
      expect(queue).not.toHaveBeenCalled()
    })

    it('adds Fediverse results to combined search when fediverse flag is on', async () => {
      mockGetFeatureFlagSnapshot.mockReturnValue({ fediverse: true })
      renderSearch()

      const input = screen.getByRole('combobox')
      fireEvent.change(input, { target: { value: 'video' } })

      await act(async () => {
        vi.advanceTimersByTime(350)
        await Promise.resolve()
      })

      expect(mockFetchCombinedSearch).toHaveBeenCalled()
      expect(mockFetchFediverseSearch).toHaveBeenCalledWith({
        q: 'video',
        limit: 3,
        signal: expect.any(AbortSignal),
      })
      expect(screen.getByRole('button', { name: 'Fediverse' })).toBeInTheDocument()
    })

    it('uses fetchCombinedSearch only for "all" tab — specific tab falls through to searchByTab', async () => {
      mockSearchByTab.mockResolvedValue({
        topics: [],
        posts: [],
        news: [],
        domains: [],
        communities: [],
        people: [],
        sources: [],
        lists: [],
        fediverse: [],
      })
      renderSearch()

      using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
      // Switch to Topics tab
      fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
      const input = screen.getByRole('combobox')
      fireEvent.change(input, { target: { value: 'hello' } })

      await act(async () => {
        vi.advanceTimersByTime(350)
        await Promise.resolve()
      })

      expect(mockFetchCombinedSearch).not.toHaveBeenCalled()
      expect(mockSearchByTab).toHaveBeenCalledWith('hello', 'topics', expect.any(AbortSignal))
      expect(queue).toHaveBeenCalledExactlyOnceWith({
        type: 'filter',
        search_kind: 'command',
        filter_name: 'tab',
        filter_value: 'topics',
      })
    })

    it('says that a tab search failed, not that nothing matched', async () => {
      mockSearchByTab.mockRejectedValue(new Error('Network error'))
      renderSearch()

      fireEvent.click(screen.getByRole('button', { name: 'Topics' }))
      const input = screen.getByRole('combobox')
      fireEvent.change(input, { target: { value: 'fail' } })

      await act(async () => {
        vi.advanceTimersByTime(350)
        await Promise.resolve()
      })

      expect(screen.getByText('Search failed. Please try again.')).toBeInTheDocument()
      expect(screen.queryByText('No results found.')).not.toBeInTheDocument()
    })

    it('says that the combined search failed, not that nothing matched', async () => {
      mockFetchCombinedSearch.mockRejectedValue(new Error('Server error'))
      renderSearch()

      const input = screen.getByRole('combobox')
      fireEvent.change(input, { target: { value: 'fail' } })

      await act(async () => {
        vi.advanceTimersByTime(350)
        await Promise.resolve()
      })

      expect(screen.getByText('Search failed. Please try again.')).toBeInTheDocument()
      expect(screen.queryByText('No results found.')).not.toBeInTheDocument()
    })

    it('pushes the selected page shortcut through the router', () => {
      push.mockClear()
      const onOpenChange = vi.fn<(open: boolean) => void>()
      render(
        <CommandSearch
          open
          onOpenChange={onOpenChange}
          isAdmin={false}
          isAuthenticated={false}
        />,
      )

      fireEvent.change(screen.getByRole('combobox'), { target: { value: 'plans' } })
      fireEvent.click(screen.getByText('Plans'))

      expect(push).toHaveBeenCalledWith('/plans')
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })
})
