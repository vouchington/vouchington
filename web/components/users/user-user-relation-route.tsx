import { renderUserList, type UserListProps } from './render-user-list'

export async function UserUserRelationRoute(props: UserListProps) {
  const list = await renderUserList(props)
  if (!list) throw new Error('Unable to load user collection')
  return list
}
