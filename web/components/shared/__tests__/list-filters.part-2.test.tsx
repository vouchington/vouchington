import {
  listFiltersNav,
  resetListFiltersNav,
  restoreListFiltersNav,
} from '@/test-helpers/components/shared/list-filters.mock-support'

import { fireEvent, render, screen } from '@testing-library/react'
import '@/test-helpers/i18n/mock-json-messages'
import * as events from '@/lib/api/client/events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ListFilters } from '../list-filters'

describe('ListFilters', () => {
  beforeEach(() => {
    resetListFiltersNav()
  })

  afterEach(() => {
    restoreListFiltersNav()
  })

  it('cuts only the reported filter value at a Unicode boundary', () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    const prefix = '😀'.repeat(500)
    const value = `${prefix}x`
    render(
      <ListFilters
        searchKind='topics'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new' },
          { label: 'Other', value },
        ]}
      />,
    )
    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value } })
    expect(queue).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'filter',
      search_kind: 'topics',
      filter_name: 'sort',
      filter_value: prefix,
    })
    expect(listFiltersNav.push).toHaveBeenCalledWith(`?sort=${encodeURIComponent(value)}`, {
      scroll: false,
    })
  })

  it('applies a changed sort only with the search button, together with the typed text', () => {
    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new' },
          { label: 'Best', value: 'best' },
        ]}
      />,
    )

    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value: 'best' } })
    fireEvent.change(screen.getByPlaceholderText('Search topics...'), { target: { value: 'visa' } })
    expect(listFiltersNav.push).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    expect(listFiltersNav.push).toHaveBeenCalledWith('?sort=best&q=visa', { scroll: false })
    // Guard against duplicate-call regressions (note: mock uses native <select>, not Radix BubbleInput)
    expect(listFiltersNav.push).toHaveBeenCalledTimes(1)
  })

  it('falls back to default sort when the URL sort is unsupported', () => {
    listFiltersNav.setSearchParams('sort=unsupported')

    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new' },
          { label: 'Best', value: 'best' },
        ]}
      />,
    )

    expect(screen.getByLabelText('Sort list')).toHaveValue('new')
  })

  it('keeps sort option descriptions available on dropdown items', () => {
    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new', description: 'Latest topics first' },
          { label: 'Best', value: 'best', description: 'Highest scoring topics first' },
        ]}
      />,
    )

    expect(screen.getByRole('option', { name: 'New' })).toHaveAttribute(
      'title',
      'Latest topics first',
    )
    expect(screen.getByRole('option', { name: 'Best' })).toHaveAttribute(
      'title',
      'Highest scoring topics first',
    )
  })

  it('clears searchDefaultSort when clearing search while it is active', () => {
    listFiltersNav.setSearchParams('q=hello&sort=relevance')

    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new' },
          { label: 'Best', value: 'best' },
        ]}
        searchOnlySortOptions={[{ label: 'Relevance', value: 'relevance' }]}
        searchDefaultSort='relevance'
      />,
    )

    const input = screen.getByPlaceholderText('Search topics...')
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.submit(input.closest('form')!)

    expect(listFiltersNav.push).toHaveBeenCalledWith('?', { scroll: false })
  })

  it('trims whitespace before submit, and the clear button waits for the submit too', () => {
    listFiltersNav.setSearchParams('q=hello')
    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[{ label: 'New', value: 'new' }]}
      />,
    )
    const input = screen.getByPlaceholderText('Search topics...')
    fireEvent.change(input, { target: { value: 'world  ' } })
    fireEvent.submit(input.closest('form')!)
    expect(listFiltersNav.push).toHaveBeenCalledWith('?q=world', { scroll: false })
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
    expect(listFiltersNav.push).toHaveBeenCalledTimes(1)
    fireEvent.submit(input.closest('form')!)
    expect(listFiltersNav.push).toHaveBeenLastCalledWith('?', { scroll: false })
  })

  it('does not override user-selected non-default sort with searchDefaultSort when starting a search', () => {
    listFiltersNav.setSearchParams('sort=best')

    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new' },
          { label: 'Best', value: 'best' },
        ]}
        searchOnlySortOptions={[{ label: 'Relevance', value: 'relevance' }]}
        searchDefaultSort='relevance'
      />,
    )

    const input = screen.getByPlaceholderText('Search topics...')
    fireEvent.change(input, { target: { value: 'hello' } })
    fireEvent.submit(input.closest('form')!)

    expect(listFiltersNav.push).toHaveBeenCalledWith('?sort=best&q=hello', { scroll: false })
  })

  it('applies each filter at once when the search field is hidden', () => {
    listFiltersNav.setSearchParams('after=cursor')
    render(
      <ListFilters
        searchKind='topics'
        defaultSort='new'
        sortOptions={[
          { label: 'New', value: 'new' },
          { label: 'Best', value: 'best' },
        ]}
        showSearch={false}
      />,
    )

    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value: 'best' } })

    expect(listFiltersNav.push).toHaveBeenCalledExactlyOnceWith('?sort=best', { scroll: false })
    expect(screen.queryByRole('button', { name: 'Search' })).toBeNull()
  })

  it('offers the relevance sort once text is typed', () => {
    render(
      <ListFilters
        searchKind='topics'
        placeholder='Search topics...'
        defaultSort='new'
        sortOptions={[{ label: 'New', value: 'new' }]}
        searchOnlySortOptions={[{ label: 'Relevance', value: 'relevance' }]}
      />,
    )
    expect(screen.queryByRole('option', { name: 'Relevance' })).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('Search topics...'), { target: { value: 'visa' } })

    expect(screen.getByRole('option', { name: 'Relevance' })).toBeInTheDocument()
  })
})
