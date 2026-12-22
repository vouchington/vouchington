'use client'

import { mergeRecords } from '@ts-shared/utils/collections'
import type { UsersListResponseBody } from '@/types/api-responses'
import { RelationPages, type RelationListProps } from './relation-pages'
import { UserList } from './user-list'

export function PaginatedUserList({
  relationAction,
  currentUserId,
  ...props
}: RelationListProps<UsersListResponseBody> & { currentUserId?: string }) {
  return (
    <RelationPages {...props}>
      {(users, remove, pages) => (
        <UserList
          users={users}
          relationAction={relationAction}
          onRemoved={remove}
          emptyTitle={props.emptyTitle}
          emptyDescription={props.emptyDescription}
          currentUserId={currentUserId}
          muted={mergeRecords(pages, page => page.muted ?? {})}
        />
      )}
    </RelationPages>
  )
}
