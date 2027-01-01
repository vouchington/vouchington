import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { PostFilters } from '../post-filters'
import { HackerNewsConfigContext } from '@/components/hacker-news/hacker-news-config-context'

/** Two or more filters share a menu. */
function openFilters() {
  fireEvent.click(screen.getByRole('button', { name: /^Filters/ }))
}

function renderWithProviders(ui: ReactNode) {
  return render(<TooltipProvider>{ui}</TooltipProvider>)
}

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({
        children,
        value,
        onValueChange,
      }: {
        children: ReactNode
        value: string
        onValueChange: (value: string) => void
      }) => (
        <select
          aria-label='Sort list'
          value={value}
          onChange={event => onValueChange(event.target.value)}
        >
          {children}
        </select>
      ),
      SelectContent: ({ children }: { children: ReactNode }) => children,
      SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      SelectTrigger: ({ children }: { children: ReactNode }) => children,
      SelectValue: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

const mockNav = createNavMock()

describe('PostFilters', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockNav.reset()
  })

  it('renders search input', () => {
    renderWithProviders(<PostFilters />)
    expect(screen.getByPlaceholderText('Search by text or #topic')).toBeInTheDocument()
  })

  it('renders sort dropdown without relevance when no search', () => {
    renderWithProviders(<PostFilters />)
    const sortSelect = screen.getByLabelText('Sort list') as HTMLSelectElement
    expect(sortSelect).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Hot' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'New' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Relevance' })).toBeNull()
  })

  it('renders relevance sort option when search query is active', () => {
    mockNav.setSearchParams('q=test+query')
    renderWithProviders(<PostFilters />)
    expect(screen.getByRole('option', { name: 'Hot' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'New' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Relevance' })).toBeInTheDocument()
  })

  it('can disable relevance sort for feed-backed lists', () => {
    mockNav.setSearchParams('q=test+query')
    renderWithProviders(<PostFilters enableRelevanceSort={false} />)

    expect(screen.getByRole('option', { name: 'Hot' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'New' })).toBeInTheDocument()
    expect(screen.queryByRole('option', { name: 'Relevance' })).toBeNull()
  })

  it('shows the time range dropdown only when asked', () => {
    const { unmount } = renderWithProviders(<PostFilters />)
    expect(screen.getAllByLabelText('Sort list')).toHaveLength(1)
    unmount()
    renderWithProviders(<PostFilters showTimeRange />)
    openFilters()
    expect(screen.getAllByLabelText('Sort list')).toHaveLength(2)
  })

  it('applies the sort with the search button', () => {
    renderWithProviders(<PostFilters />)
    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value: 'new' } })
    expect(mockNav.push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    expect(mockNav.push).toHaveBeenCalledWith(
      expect.stringContaining('sort=new'),
      expect.any(Object),
    )
  })

  it('selects active sort filter', () => {
    mockNav.setSearchParams('sort=hot')
    renderWithProviders(<PostFilters />)

    expect(screen.getByLabelText('Sort list')).toHaveProperty('value', 'hot')
  })

  it('shows current search query in input', () => {
    mockNav.setSearchParams('q=test+query')
    renderWithProviders(<PostFilters />)

    const input = screen.getByPlaceholderText('Search by text or #topic') as HTMLInputElement
    expect(input.value).toBe('test query')
  })

  it('can hide search input', () => {
    renderWithProviders(<PostFilters showSearch={false} />)
    expect(screen.queryByPlaceholderText('Search by text or #topic')).toBeNull()
  })

  it('does not show a separate Post Type filter', () => {
    renderWithProviders(<PostFilters />)
    expect(screen.queryByText('Post Type')).toBeNull()
  })
})

const rangeConfigs = {
  '1m': { references_visible: true, post_time_range_cap: '1m' },
  '1y': { references_visible: true, post_time_range_cap: '1y' },
  all: { references_visible: true, post_time_range_cap: 'all' },
} as const

describe('Hacker News range cap', () => {
  it.each([
    ['1m', ['1w', '1m']],
    ['1y', ['1w', '1m', '1y']],
    ['all', ['1w', '1m', '1y', 'all']],
  ] as const)('offers ranges up to %s and clamps an all-time URL', (cap, options) => {
    mockNav.reset()
    mockNav.setSearchParams('hacker_news=1&time_range=all')
    const config = rangeConfigs[cap]
    renderWithProviders(
      <HackerNewsConfigContext.Provider value={config}>
        <PostFilters
          showTimeRange
          showHackerNewsFilter
        />
      </HackerNewsConfigContext.Provider>,
    )
    openFilters()
    const select = screen
      .getAllByLabelText<HTMLSelectElement>('Sort list')
      .find(element => Array.from(element.options).some(option => option.value === '1w'))!
    expect(Array.from(select.options).map(option => option.value)).toEqual(options)
    expect(select.value).toBe(cap)
  })
  it('bounds the time range as soon as the filter is ticked, before it is applied', () => {
    mockNav.reset()
    renderWithProviders(
      <HackerNewsConfigContext.Provider value={rangeConfigs['1y']}>
        <PostFilters
          showTimeRange
          showHackerNewsFilter
        />
      </HackerNewsConfigContext.Provider>,
    )
    openFilters()
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hacker News' }))
    const range = screen
      .getAllByLabelText<HTMLSelectElement>('Sort list')
      .find(element => Array.from(element.options).some(option => option.value === '1w'))!

    expect(range).toHaveValue('1y')
    expect(Array.from(range.options).map(option => option.value)).not.toContain('all')
    expect(mockNav.push).not.toHaveBeenCalled()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Search' }))
    expect(mockNav.push).toHaveBeenCalledExactlyOnceWith('?hacker_news=1&time_range=1y', {
      scroll: false,
    })
  })
})
