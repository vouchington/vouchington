import type { FilterControl } from './filter-controls'
import { ListFiltersPathSelect, type ListFilterPaths } from './list-filters-path-select'

/** The filter menu's entry for `paths`. The first page is the default. */
export function pathFilterControl(
  paths: ListFilterPaths,
  value: string | undefined,
  onValueChange: (href: string) => void,
): FilterControl {
  const shown = value ?? paths.current
  return {
    key: 'path',
    label: paths.label,
    active: shown !== paths.options[0]?.href,
    control: (
      <ListFiltersPathSelect
        paths={paths}
        value={shown}
        onValueChange={onValueChange}
      />
    ),
  }
}
