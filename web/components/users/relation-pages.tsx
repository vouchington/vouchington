import { useState, useMemo, type FocusEvent, type ReactNode } from 'react'
import {
  getPaginatedQueryKey,
  useQueryScopedRemovals,
} from '@vouchington/api-client/paginated-list'
import { mergePageResultsById } from '@ts-shared/utils/collections'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { EmptyState } from '@/components/shared/empty-state'
import { useRemovalFocus } from '@/hooks/use-removal-focus'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { getPaginatedPage } from '@/lib/api/client'
import type { ListResponse } from '@/types/api-responses/shared'
import type { RelationManagementActionConfig } from './relation-management-action'

const emptyParams: PaginatedListParams = {}

export interface RelationListProps<Page> {
  initialData: Page
  endpoint: string
  params?: PaginatedListParams
  emptyTitle: string
  emptyDescription: string
  relationAction?: RelationManagementActionConfig
}

/**
 * Pages of rows that a button in the row, or the refresh after it, can remove. Each row is a
 * `RelationRow`, so that the keyboard focus moves to the next one.
 */
export function RelationPages<Page extends ListResponse<{ id: string }>>({
  initialData,
  endpoint,
  params = emptyParams,
  emptyTitle,
  emptyDescription,
  emptyIcon,
  children,
}: RelationListProps<Page> & {
  emptyIcon?: 'inbox'
  children: (rows: Page['results'], remove: (id: string) => void, pages: Page[]) => ReactNode
}) {
  const { remove, removedIds } = useQueryScopedRemovals(getPaginatedQueryKey(endpoint, params))
  // The hook keys the loaded pages by the first cursor. Removing a row may
  // shift that cursor on router.refresh(). Keep the original boundary once
  // we have older pages, whose last cursor still owns continuation.
  const [boundary, setBoundary] = useState<Page['page_info']>()
  const firstPage = useMemo(
    () => (boundary && removedIds.size ? { ...initialData, page_info: boundary } : initialData),
    [initialData, boundary, removedIds.size],
  )
  // The row that last had the focus is the one whose button was pressed.
  const [focusedRow, setFocusedRow] = useState<string | null>(null)
  const listFocus = useRemovalFocus(focusedRow)
  const state = usePaginatedList(firstPage, endpoint, params)

  function handleLoadMore() {
    // A failed viewer refresh can leave a Retry button without a continuation cursor.
    if (state.fetchError && !state.hasNextPage) {
      return state.refreshLoadedPages(() => getPaginatedPage<Page>(endpoint, params))
    }
    return state.loadMore()
  }

  function rememberFocusedRow(event: FocusEvent<HTMLElement>) {
    const row = event.target.closest<HTMLElement>('[data-focus-row]')
    if (row?.dataset.focusRow) setFocusedRow(row.dataset.focusRow)
  }

  function handleRemoved(id: string) {
    setBoundary(state.pages.length > 1 ? firstPage.page_info : undefined)
    remove(id)
  }

  const rows = mergePageResultsById<Page['results'][number]>(state.pages).filter(
    row => !removedIds.has(row.id),
  )
  return (
    <div
      ref={listFocus}
      className='space-y-6'
      onFocus={rememberFocusedRow}
    >
      <InfiniteScroll
        hasNextPage={state.hasNextPage && !!endpoint}
        endCursor={state.endCursor}
        onLoadMore={handleLoadMore}
        loadingMore={state.loadingMore}
        fetchError={state.fetchError}
        clearError={state.clearError}
        resetKey={state.resetKey}
        itemCount={rows.length}
        emptyState={
          <div
            data-focus-fallback
            tabIndex={-1}
            className='rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring'
          >
            <EmptyState
              icon={emptyIcon}
              title={emptyTitle}
              description={emptyDescription}
            />
          </div>
        }
      >
        {children(rows, handleRemoved, state.pages)}
      </InfiniteScroll>
    </div>
  )
}
