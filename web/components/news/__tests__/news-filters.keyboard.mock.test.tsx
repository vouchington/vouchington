import * as events from '@/lib/api/client/events'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule, createNavMock } from '@/test-helpers/next-navigation-mock'
import { expectInputEnterSubmits } from '@/test-helpers/form-keyboard'
import { NewsFilters } from '../news-filters'

vi.mock(
  import('next/navigation'),
  () => navMockModule as unknown as typeof import('next/navigation'),
)

const mockNav = createNavMock()

describe('NewsFilters — keyboard submit', () => {
  beforeEach(() => {
    mockNav.reset()
    mockNav.setPathname('/news')
  })

  it('submits via Enter on the news search input through the Next router', () => {
    render(<NewsFilters searchKind='news' />)

    const input = screen.getByLabelText('Search news') as HTMLInputElement
    expect(input).toHaveAttribute('placeholder', 'Search by text or #topic')
    input.focus()
    fireEvent.change(input, { target: { value: 'inflation' } })

    void expectInputEnterSubmits({ input, onSubmit: mockNav.push })
    expect(mockNav.push).toHaveBeenCalledWith('?q=inflation', { scroll: false })
    expect(document.activeElement).toBe(input)
  })

  it('queues only submitted text and keeps the full query for navigation', () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    render(<NewsFilters searchKind='news' />)
    const input = screen.getByLabelText('Search news')
    const prefix = `${'a'.repeat(499)}😀`
    const query = `${prefix}more`
    fireEvent.change(input, { target: { value: query } })
    expect(queue).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'search',
      search_kind: 'news',
      search_text: prefix,
    })
    expect(mockNav.push).toHaveBeenCalledWith(`?q=${encodeURIComponent(query)}`, { scroll: false })
  })

  it('renders a visible search submit button', () => {
    render(<NewsFilters searchKind='news' />)

    const button = screen.getByRole('button', { name: 'Search' })
    expect(button).toBeVisible()
  })

  it('preserves input focus when initialQ updates after submit', () => {
    const { rerender } = render(<NewsFilters searchKind='news' />)

    const input = screen.getByPlaceholderText('Search by text or #topic') as HTMLInputElement
    input.focus()
    fireEvent.change(input, { target: { value: 'inflation' } })
    fireEvent.submit(input.closest('form')!)

    mockNav.setSearchParams('q=inflation')
    rerender(<NewsFilters searchKind='news' />)

    expect(screen.getByPlaceholderText('Search by text or #topic')).toBe(input)
    expect(document.activeElement).toBe(input)
  })
})
