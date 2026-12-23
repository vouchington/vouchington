interface SortOption<T extends string = string> {
  value: T
}

export function getSearchDefaultSortValidationError<U extends string>(
  searchDefaultSort: NoInfer<U> | undefined,
  searchOnlySortOptions: SortOption<U>[] | undefined,
): string | undefined {
  if (searchDefaultSort == null) return undefined
  if (searchOnlySortOptions == null) {
    // ast-grep-ignore: web-english -- for developers who set the filters up wrongly
    return `ListFilters: searchDefaultSort "${searchDefaultSort}" is set but searchOnlySortOptions is absent`
  }
  if (!searchOnlySortOptions.some(opt => opt.value === searchDefaultSort)) {
    // ast-grep-ignore: web-english -- for developers who set the filters up wrongly
    return `ListFilters: searchDefaultSort "${searchDefaultSort}" must be present in searchOnlySortOptions`
  }
  return undefined
}
