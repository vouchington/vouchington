import * as events from '@/lib/api/client/events'
import '@/test-helpers/i18n/mock-json-messages'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { HackerNewsFilterToggle } from '../hacker-news-filter-toggle'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)
const nav = createNavMock()

const LABEL = 'Seen or mentioned on Hacker News'

describe('HackerNewsFilterToggle', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    nav.reset()
  })

  // The browser lays the group out from this attribute before the label has been parsed.
  it('puts the text of its label on the group, ahead of its children', () => {
    render(<HackerNewsFilterToggle searchKind='news' />)

    const checkbox = screen.getByRole('checkbox', { name: LABEL })
    expect(checkbox.closest('[data-label]')).toHaveAttribute('data-label', LABEL)
  })

  it('adds the filter, bounds the time range and drops the cursor when checked', () => {
    nav.setSearchParams('after=cursor')
    render(
      <HackerNewsFilterToggle
        searchKind='posts'
        boundPostTimeRange
      />,
    )

    fireEvent.click(screen.getByRole('checkbox', { name: LABEL }))

    expect(nav.push).toHaveBeenCalledWith('?hacker_news=1&time_range=1y', { scroll: false })
  })

  it('removes the filter when unchecked', () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    nav.setSearchParams('hacker_news=1&q=rust')
    render(<HackerNewsFilterToggle searchKind='news' />)

    fireEvent.click(screen.getByRole('checkbox', { name: LABEL }))

    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'filter',
      search_kind: 'news',
      filter_name: 'hacker_news',
      filter_value: '0',
    })
    expect(nav.push).toHaveBeenCalledWith('?q=rust', { scroll: false })
  })
})
