import { serverApi } from './instance'

export function previewCommunityInvite(token: string) {
  return serverApi.post<{ name: string | null }>('/api/v1/communities/invite-previews', { token })
}
