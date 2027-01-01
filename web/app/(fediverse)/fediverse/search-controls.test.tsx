import {
  listFiltersNav,
  resetListFiltersNav,
  restoreListFiltersNav,
} from '@/test-helpers/components/shared/list-filters.mock-support'

import { fireEvent, render, screen } from '@testing-library/react'
import '@/test-helpers/i18n/mock-json-messages'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { FediverseFilters } from './search-controls'

describe('FediverseFilters', () => {
  beforeEach(() => {
    resetListFiltersNav()
  })

  afterEach(() => {
    restoreListFiltersNav()
  })

  it('applies the provider with the search button, and All removes it', () => {
    listFiltersNav.setSearchParams('q=privacy&provider=lemmy')
    const { rerender } = render(<FediverseFilters />)
    const provider = screen.getByRole('combobox')
    expect(provider).toHaveValue('lemmy')

    fireEvent.change(provider, { target: { value: 'peertube' } })
    expect(listFiltersNav.push).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(listFiltersNav.push).toHaveBeenLastCalledWith('?q=privacy&provider=peertube', {
      scroll: false,
    })

    listFiltersNav.setSearchParams('q=privacy&provider=peertube')
    rerender(<FediverseFilters />)
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'all' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(listFiltersNav.push).toHaveBeenLastCalledWith('?q=privacy', { scroll: false })
  })
})
