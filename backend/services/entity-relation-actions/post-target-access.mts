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
 * Read all candidate roots once, then check visibility before delegated consent for each
 * target independently. Each write guard rechecks its own root inside the transaction.
 */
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
