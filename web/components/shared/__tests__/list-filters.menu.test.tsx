import {
  listFiltersNav,
  resetListFiltersNav,
  restoreListFiltersNav,
} from '@/test-helpers/components/shared/list-filters.mock-support'

import { fireEvent, render, screen, within } from '@testing-library/react'
import '@/test-helpers/i18n/mock-json-messages'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ListFilters } from '../list-filters'
import { HackerNewsFilterToggle } from '@/components/hacker-news/hacker-news-filter-toggle'

describe('ListFilters menu', () => {
  beforeEach(() => {
    resetListFiltersNav()
  })

  afterEach(() => {
    restoreListFiltersNav()
  })

  it('puts two or more filters in one menu between the field and the last button, with a count', () => {
    render(<TwoFilters />)
    const controls = [
      screen.getByPlaceholderText('Search topics...'),
      screen.getByRole('button', { name: 'Filters' }),
      screen.getByRole('button', { name: 'Search' }),
    ]
    const inDomOrder = [...controls].toSorted((a, b) =>
      a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
    )
    expect(inDomOrder).toStrictEqual(controls)
    expect(screen.queryByLabelText('Sort list')).toBeNull()

    fireEvent.click(controls[1]!)
    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value: 'best' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hacker News' }))

    expect(controls[1]).toHaveAccessibleName('Filters (2)')
    expect(listFiltersNav.push).not.toHaveBeenCalled()

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Search' }))

    expect(listFiltersNav.push).toHaveBeenCalledExactlyOnceWith('?sort=best&hacker_news=1', {
      scroll: false,
    })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('drops choices that were not applied when the address changes, but not for the view', () => {
    const { rerender } = render(<TwoFilters />)
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Hacker News' }))

    listFiltersNav.setSearchParams('view=list')
    rerender(<TwoFilters />)
    expect(screen.getByRole('checkbox', { name: 'Hacker News' })).toBeChecked()

    listFiltersNav.setSearchParams('q=visa')
    rerender(<TwoFilters />)
    expect(screen.getByRole('checkbox', { name: 'Hacker News' })).not.toBeChecked()
  })

  it('opens the chosen page of the list with the search button, keeping the search', () => {
    listFiltersNav.setSearchParams('q=visa&after=cursor')
    render(
      <ListFilters
        searchKind='news'
        defaultSort='new'
        sortOptions={[]}
        showSort={false}
        paths={{
          label: 'News type',
          current: '/news',
          options: [
            { label: 'All', href: '/news' },
            { label: 'Sources', href: '/news/sources' },
          ],
        }}
      />,
    )

    fireEvent.change(screen.getByLabelText('Sort list'), { target: { value: '/news/sources' } })
    expect(listFiltersNav.push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))

    expect(listFiltersNav.push).toHaveBeenCalledExactlyOnceWith('/news/sources?q=visa', {
      scroll: false,
    })
  })
})

function TwoFilters() {
  return (
    <ListFilters
      searchKind='topics'
      placeholder='Search topics...'
      defaultSort='new'
      sortOptions={[
        { label: 'New', value: 'new' },
        { label: 'Best', value: 'best' },
      ]}
      filters={[{ param: 'hacker_news', control: <HackerNewsFilterToggle searchKind='posts' /> }]}
    />
  )
}
