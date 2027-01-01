import type { Context } from '@jongleberry/api-server'
import { getErrorStatus } from '@vouchington/server-utils/api-errors'
import { loadCommunityForViewer } from '@services/communities'
import type { PrivateUser } from '@services/users/types'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'

export async function loadCommunityForRead(
  ctx: Context,
  currentUser: PrivateUser | null,
  idOrSlug: string,
) {
  try {
    return await loadCommunityForViewer(currentUser, idOrSlug)
  } catch (err) {
    // Anonymous viewers always see the same miss for absent and private communities.
    // Leave successful lookups to the route's own visibility and cache policy.
    if (getErrorStatus(err) === 404) setAnonymousPublicCacheHeaders(ctx, currentUser)
    throw err
  }
}
