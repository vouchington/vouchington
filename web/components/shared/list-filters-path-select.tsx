'use client'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { FILTER_CONTROL_HEIGHT } from './filter-control-height'

export interface ListFilterPaths {
  label: string
  current: string
  /** The first one is the default. */
  options: { label: string; href: string }[]
}

/** A filter whose choices are separate pages of the same list. */
export function ListFiltersPathSelect({
  paths,
  value,
  onValueChange,
}: {
  paths: ListFilterPaths
  value: string
  onValueChange: (href: string) => void
}) {
  return (
    <Select
      value={value}
      onValueChange={onValueChange}
    >
      <SelectTrigger
        aria-label={paths.label}
        data-pw='list-filters-path-trigger'
        className={`w-32 sm:w-36 ${FILTER_CONTROL_HEIGHT}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {paths.options.map(option => (
          <SelectItem
            key={option.href}
            value={option.href}
            data-pw='list-filters-path-option'
          >
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
