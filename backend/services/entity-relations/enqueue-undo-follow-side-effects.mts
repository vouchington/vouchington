import { awaitReportedEnqueueAdmission } from '@queues/background/enqueues'
import { enqueueBulkReconcileBlueskyFollow } from '@queues/bluesky-follow-propagation/enqueues'
import type { EntityRelationMetadata } from './metadata.mts'

export type DeletedFollowPair = {
  subjectId: string
  objectId: string
}

// Shared by softDeleteEntityRelation (single subject, many objects) and
// softDeleteEntityRelationsForSubjects (many subjects, single object) so both user->follow->user
// delete paths emit the same Bluesky-propagation side effect for every relation
// actually deleted by the caller's UPDATE ... RETURNING — never for a relation an
// idempotent retry or an already-inactive unfollow/block left untouched.
export function enqueueUndoFollowSideEffects(
  relation: EntityRelationMetadata,
  deletedPairs: DeletedFollowPair[],
): Promise<void> {
  if (
    relation.subject_type !== 'user' ||
    relation.predicate !== 'follow' ||
    relation.object_type !== 'user' ||
    deletedPairs.length === 0
  ) {
    return Promise.resolve()
  }

  return awaitReportedEnqueueAdmission(() =>
    enqueueBulkReconcileBlueskyFollow(
      deletedPairs.map(pair => ({ followerUserId: pair.subjectId, followeeUserId: pair.objectId })),
    ),
  ).then(() => undefined)
}
