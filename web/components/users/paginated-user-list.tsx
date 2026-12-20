'use client'

import { getPaginatedQueryKey } from '@vouchington/api-client'
import { useQueryScopedRemovals } from '@vouchington/api-client/paginated-list'
import type { RelationManagementActionConfig } from './relation-management-action'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { UsersListResponseBody } from '@/types/api-responses'
import { UserList } from './user-list'

export function PaginatedUserList({
  initialData,
  endpoint,
  emptyTitle,
  emptyDescription,
  relationAction,
  currentUserId,
}: {
  initialData: UsersListResponseBody
  endpoint: string
  emptyTitle: string
  emptyDescription: string
  relationAction?: RelationManagementActionConfig
  currentUserId?: string
}) {
  const state = usePaginatedList(initialData, endpoint, {})
  const { remove: removeUser, removedIds } = useQueryScopedRemovals(
    getPaginatedQueryKey(endpoint, {}),
  )
  const users = mergePageResultsById(state.pages).filter(user => !removedIds.has(user.id))
  const muted = mergeRecords(state.pages, page => page.muted ?? {})
  const handleLoadMore = state.loadMore

  const list = (
    <UserList
      users={users}
      relationAction={relationAction}
      onRemoved={removeUser}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      currentUserId={currentUserId}
      muted={muted}
    />
  )

  return (
    <InfiniteScroll
      hasNextPage={state.hasNextPage}
      endCursor={state.endCursor}
      onLoadMore={handleLoadMore}
      loadingMore={state.loadingMore}
      fetchError={state.fetchError}
      clearError={state.clearError}
      resetKey={state.resetKey}
      itemCount={users.length}
      emptyState={list}
    >
      {list}
    </InfiniteScroll>
  )
}
