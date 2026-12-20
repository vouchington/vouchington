import { serverHead } from './instance'

export async function canViewUserFollowList(
  idOrUsername: string,
  listType: 'followers' | 'following',
) {
  const response = await serverHead(
    `/api/v1/users/${encodeURIComponent(idOrUsername)}/users/${listType}`,
  )
  if ([401, 403, 404].includes(response.status)) return false
  if (!response.ok) throw new Error(`Unable to check user collection access (${response.status})`)
  return true
}
