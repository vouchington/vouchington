import type { SearchKind } from '@ts-shared/utils/analytics-event'
import { useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { recordFilter, recordSearch } from '@/lib/api/client/reader-interaction'
import { withFilterChanges, type FilterReport } from './filter-form-context'

type FilterChanges = Record<string, string | undefined>

interface FilterDraft {
  changes: FilterChanges
  reports: Record<string, FilterReport>
  path?: string
}

const EMPTY_DRAFT: FilterDraft = { changes: {}, reports: {} }

/**
 * The search text and filter choices of a list's form that are not in the address yet. They start
 * over when the address changes `watchedParams`, such as after a submit or Back.
 */
export function useListFilterDraft(
  searchKind: SearchKind,
  watchedParams: string[],
  currentPath?: string,
) {
  const { push } = useRouter()
  const searchParams = useSearchParams()
  const appliedText = searchParams.get('q') || ''
  const [text, setText] = useState(appliedText)
  const [draft, setDraft] = useState(EMPTY_DRAFT)
  const appliedKey = JSON.stringify([
    appliedText,
    currentPath,
    ...watchedParams.map(name => searchParams.get(name)),
  ])
  const [syncedKey, setSyncedKey] = useState(appliedKey)
  if (syncedKey !== appliedKey) {
    setSyncedKey(appliedKey)
    setText(appliedText)
    setDraft(EMPTY_DRAFT)
  }

  return {
    appliedText,
    text,
    setText,
    changes: draft.changes,
    params: withFilterChanges(searchParams, draft.changes),
    update(changes: FilterChanges, report?: FilterReport) {
      setDraft(current => ({
        ...current,
        changes: { ...current.changes, ...changes },
        // A choice that this update replaces is never applied, so it is not reported.
        reports: {
          ...Object.fromEntries(
            Object.entries(current.reports).filter(([name]) => !(name in changes)),
          ),
          ...(report ? { [report[1]]: report } : {}),
        },
      }))
    },
    path: draft.path ?? currentPath,
    setPath: (path: string) => setDraft(current => ({ ...current, path })),
    /** Puts the draft, with `extraChanges` on top, in the address. */
    apply(extraChanges: FilterChanges) {
      const query = text.trim()
      const next = withFilterChanges(searchParams, {
        ...draft.changes,
        q: query || undefined,
        ...extraChanges,
      })
      const reports = Object.entries(draft.reports).filter(
        ([name]) => next.get(name) !== searchParams.get(name),
      )
      for (const [, report] of reports) recordFilter(...report)
      if (query !== appliedText || reports.length === 0) recordSearch(searchKind, query)
      push(`${draft.path ?? ''}?${next.toString()}`, { scroll: false })
    },
  }
}
