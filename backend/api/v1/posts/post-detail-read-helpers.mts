import { getRequestedPostReadState } from '@services/posts'
import { getAnonymousPostSnapshotByAnyCached } from '@services/posts/anonymous-snapshot'
import { getRouteAccessPost, getRoutePostByAnyCached } from '@services/posts/route-access'
import type { PrivateUser } from '@services/users/types'

/** The post behind a detail URL and how the viewer may read it; null when they may not. */
export async function getPostDetailRead(currentUser: PrivateUser | null, idOrSlug: string) {
  if (!currentUser) return getAnonymousPostSnapshotByAnyCached(idOrSlug)
  const { post, root } = await getRoutePostByAnyCached(idOrSlug, { includeDeleted: true })
  if (!post || !(await getRouteAccessPost(post, root))) return { post: null, readState: null }
  const readState = await getRequestedPostReadState(
    currentUser,
    post,
    post.root_post_id ? root : null,
    { includeOwnUnapprovedCommunityPost: true, includeModeratedRemovedPost: true },
  )
  return { post, readState }
}
