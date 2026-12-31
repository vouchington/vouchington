import { getFollowableListIds } from '@services/lists/followed'

export function createListBookmarkTargetResolver(currentUserId: string) {
  return async (ids: string[]) => {
    const followableIds = new Set(await getFollowableListIds(currentUserId, ids))
    return ids.map(id => {
      const canonicalId = id.toLowerCase()
      return followableIds.has(canonicalId) ? canonicalId : null
    })
  }
}
