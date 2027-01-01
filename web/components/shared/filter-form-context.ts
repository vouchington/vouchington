'use client'

import { createContext, useContext } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { recordFilter } from '@/lib/api/client/reader-interaction'

export type FilterReport = Parameters<typeof recordFilter>

interface FilterForm {
  /** The address's filters, with any choices the form has not submitted yet. */
  params: URLSearchParams
  /** Changes filters; `undefined` removes one. The report is sent when the change is applied. */
  update: (changes: Record<string, string | undefined>, report?: FilterReport) => void
}

export const FilterFormContext = createContext<FilterForm | null>(null)

export function withFilterChanges(
  current: { toString: () => string },
  changes: Record<string, string | undefined>,
) {
  const params = new URLSearchParams(current.toString())
  for (const [name, value] of Object.entries(changes)) {
    if (value) params.set(name, value)
    else params.delete(name)
  }
  params.delete('after')
  return params
}

/**
 * The filters a control reads and changes. Inside a search form a change waits for the submit;
 * a control on its own applies it at once.
 */
export function useFilterForm(): FilterForm {
  const form = useContext(FilterFormContext)
  const { push } = useRouter()
  const searchParams = useSearchParams()
  if (form) return form
  return {
    params: new URLSearchParams(searchParams.toString()),
    update(changes, report) {
      if (report) recordFilter(...report)
      push(`?${withFilterChanges(searchParams, changes).toString()}`, { scroll: false })
    },
  }
}
