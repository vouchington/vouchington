import type { PrivateUser } from '@services/users/types'
import { loadCommunityDetail } from '../get.mts'

export async function loadCommunityForApplicationQuestions(
  currentUser: PrivateUser | null,
  idOrSlug: string,
) {
  const { community } = await loadCommunityDetail(currentUser, idOrSlug)
  return community
}
