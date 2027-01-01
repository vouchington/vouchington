'use client'

import type { SearchKind } from '@ts-shared/utils/analytics-event'
import { Fragment, useId, useRef } from 'react'
import { Label } from '@/components/ui/label'
import { HashtagSearchInput } from '@/components/shared/hashtag-search-input'
import { getSearchDefaultSortValidationError } from './list-filters-validation'
import { useTranslations } from '@/lib/i18n/use-translations'
import { FilterControls, type FilterControl, type ListFilter } from './filter-controls'
import { FilterFormContext, useFilterForm } from './filter-form-context'
import type { ListFilterPaths } from './list-filters-path-select'
import { ListFiltersSortSelect } from './list-filters-sort-select'
import { pathFilterControl } from './path-filter-control'
import { SearchSubmitButton } from './search-submit-button'
import { useListFilterDraft } from './use-list-filter-draft'

interface SortOption<T extends string = string> {
  label: string
  value: T
  description?: string
}

interface ListFiltersProps<T extends string = string, U extends string = T> {
  searchKind: SearchKind
  placeholder?: string
  defaultSort: T
  sortOptions: SortOption<T>[]
  searchOnlySortOptions?: SortOption<U>[] // Shown when the search field has text, or when selected
  searchDefaultSort?: NoInfer<U> // Auto-selected sort when search starts (must be in searchOnlySortOptions)
  searchLabel?: string
  showSearch?: boolean
  showSort?: boolean
  enableHashtagSearch?: boolean
  /** Filters besides the sort, in display order. */
  filters?: ListFilter[]
  /** A filter that opens another page of the list, shown first. Needs the search field. */
  paths?: ListFilterPaths
}

const NO_FILTERS: ListFilter[] = []

/**
 * A list's search field, filters and submit button: one form, so nothing applies before the submit.
 * Without the search field each filter applies at once.
 */
export function ListFilters<T extends string = string, U extends string = T>({
  searchKind,
  placeholder,
  defaultSort,
  sortOptions,
  searchOnlySortOptions,
  searchDefaultSort,
  searchLabel,
  showSearch = true,
  showSort = true,
  enableHashtagSearch = false,
  filters = NO_FILTERS,
  paths,
}: ListFiltersProps<T, U>) {
  const t = useTranslations()
  const validationError = getSearchDefaultSortValidationError(
    searchDefaultSort,
    searchOnlySortOptions,
  )
  if (validationError) {
    console.error(validationError)
  }
  const validatedSearchDefaultSort = validationError ? undefined : searchDefaultSort
  const searchInputId = useId()
  const searchInputRef = useRef<HTMLInputElement>(null)
  const applyAtOnce = useFilterForm()
  const draft = useListFilterDraft(
    searchKind,
    ['sort', ...filters.map(filter => filter.param)],
    paths?.current,
  )
  const params = showSearch ? draft.params : applyAtOnce.params
  const query = draft.text.trim()
  const requestedSort = params.get('sort') || defaultSort
  const allSortOptions = [
    ...sortOptions,
    ...(searchOnlySortOptions ?? []).filter(option => query || option.value === requestedSort),
  ]
  const currentSort = allSortOptions.some(option => option.value === requestedSort)
    ? requestedSort
    : defaultSort

  function submit() {
    if (!query && searchOnlySortOptions?.some(option => option.value === currentSort)) {
      draft.apply({ sort: undefined })
    } else if (
      query &&
      query !== draft.appliedText &&
      validatedSearchDefaultSort &&
      currentSort === defaultSort &&
      // A sort picked for this search stays, even when it is the default one.
      !('sort' in draft.changes)
    ) {
      draft.apply({ sort: validatedSearchDefaultSort })
    } else {
      draft.apply({})
    }
  }

  const filterForm = showSearch ? { params, update: draft.update } : applyAtOnce
  const sortSelect = (
    <ListFiltersSortSelect
      value={currentSort}
      options={allSortOptions}
      onValueChange={value =>
        filterForm.update(
          { sort: value },
          value === currentSort ? undefined : [searchKind, 'sort', value],
        )
      }
    />
  )
  if (!showSearch) {
    return (
      <div className='flex flex-1 flex-wrap items-center gap-2'>
        {showSort && sortSelect}
        {filters.map(filter => (
          <Fragment key={filter.param}>{filter.control}</Fragment>
        ))}
      </div>
    )
  }

  const controls: FilterControl[] = []
  if (paths) controls.push(pathFilterControl(paths, draft.path, draft.setPath))
  if (showSort) {
    controls.push({
      key: 'sort',
      label: t('extracted.shared.listFilters.sort_bec69036'),
      active: currentSort !== defaultSort,
      control: sortSelect,
    })
  }
  for (const filter of filters) {
    controls.push({
      key: filter.param,
      label: filter.label,
      active: params.has(filter.param),
      control: filter.control,
    })
  }
  // The browser can paint before the HTML for every control has arrived, and each later one would
  // then squeeze and move those before it. The row stays invisible until its end marker is there.
  return (
    <FilterFormContext value={filterForm}>
      <form
        className='flex min-w-0 grow basis-60 items-center gap-2 not-has-[[data-list-filters-end]]:invisible'
        onSubmit={e => {
          e.preventDefault()
          submit()
        }}
      >
        <Label
          htmlFor={searchInputId}
          className='sr-only'
        >
          {searchLabel ?? t('extracted.shared.listFilters.searchList_973f2b2b')}
        </Label>
        <HashtagSearchInput
          ref={searchInputRef}
          id={searchInputId}
          name='q'
          placeholder={placeholder}
          value={draft.text}
          onValueChange={text => draft.setText(text)}
          enableHashtagSearch={enableHashtagSearch}
          appliedValue={draft.appliedText}
          onClearValue={() => {
            draft.setText('')
            // The clear button disappears with the text, so the focus goes back to the field.
            searchInputRef.current?.focus()
          }}
          data-pw='list-filters-search-input'
          data-route-focus-target='primary'
        />
        <FilterControls
          filters={controls}
          onSubmit={submit}
        />
        <SearchSubmitButton
          label={t('extracted.shared.listFilters.search_49c266ba')}
          data-pw='list-filters-search-submit'
        />
        <span
          hidden
          data-list-filters-end
        />
      </form>
    </FilterFormContext>
  )
}
