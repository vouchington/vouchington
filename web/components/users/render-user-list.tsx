import { getUserUsersCollection } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { PaginatedUserList } from './paginated-user-list'
import { relationFirstPage } from './relation-first-page'
import { getOwnerRelationAction } from './user-relation-owner-action'
import type { RelationManagementActionConfig } from './relation-management-action'

export interface UserListProps {
  idOrUsername: string
  listType:
    | 'following'
    | 'followers'
    | 'blocked'
    | 'muted'
    | 'subscribed-posts'
    | 'dismissed-recommendations'
  emptyTitle: string
  emptyDescription: string
  relationAction?: RelationManagementActionConfig
}

export async function renderUserList({
  idOrUsername,
  listType,
  emptyTitle,
  emptyDescription,
  relationAction,
}: UserListProps) {
  const [usersData, resolvedRelationAction, currentUser] = await Promise.all([
    getUserUsersCollection(idOrUsername, listType, relationFirstPage),
    relationAction && getOwnerRelationAction(idOrUsername, relationAction),
    getCurrentUser(),
  ])
  if (!usersData) return null

  return (
    <PaginatedUserList
      initialData={usersData}
      endpoint={`/api/v1/users/${encodeURIComponent(idOrUsername)}/users/${listType}`}
      emptyTitle={emptyTitle}
      emptyDescription={emptyDescription}
      relationAction={resolvedRelationAction}
      currentUserId={currentUser?.id}
    />
  )
}
