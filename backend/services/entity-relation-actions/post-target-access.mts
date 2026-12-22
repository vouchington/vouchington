import {
  assertLoadedPostMutationAccess,
  loadPostMutationAccess,
  assertPostMutationAccess,
} from '@services/entity-relations/post-access'
import type { UpsertEntityRelationOptions } from '@services/entity-relations/upsert'
import { entityRelationViewerFor } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import type { EntityRelationActionAuthority } from './create.mts'

/** The state-dependent recheck a write runs inside its own transaction. */
export type PostTargetGuard = NonNullable<UpsertEntityRelationOptions['postMutationGuard']>

/**
 * Authorizes naming one post as the target of a write. Ordinary existence and visibility come
 * first, so a hidden post is never disclosed. A delegated credential then needs the exact
 * `post-relations.owned-private:write` grant, and must own the post and its root, to reach a
 * private post. Returns the same plain check for the write transaction.
 */
export async function assertPostTargetAccess(
  currentUser: PrivateUser,
  authority: EntityRelationActionAuthority,
  postId: string,
): Promise<PostTargetGuard> {
  const guardFor = await loadPostTargetGuards(currentUser, authority, [postId])
  return guardFor(postId)
}

export async function loadPostTargetGuards(
  currentUser: PrivateUser,
  authority: EntityRelationActionAuthority,
  objectIds: string[],
) {
  const viewer = entityRelationViewerFor(currentUser)
  const access = await loadPostMutationAccess(viewer, { subjectIds: [], objectIds })
  return (postId: string): PostTargetGuard => {
    const posts = { subjectIds: [], objectIds: [postId] }
    const snapshot = access.snapshots.get(postId)
    const rootIds = assertLoadedPostMutationAccess(authority, posts, {
      ...access,
      snapshots: new Map(snapshot ? [[postId, snapshot]] : []),
    })
    return {
      assertAllowed: query =>
        assertPostMutationAccess(viewer, authority, posts, { query }, rootIds).then(
          () => undefined,
        ),
    }
  }
}
