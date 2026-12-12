import sql, { type SQLStatement } from 'sql-template-strings'
import type { EntityRelationMetadata } from './metadata.mts'
import type { DeletedFollowPair } from './enqueue-undo-follow-side-effects.mts'
import { getUndoFollowActivityId } from '@queues/activitypub/enqueues/delivery'

type DeletedPair = {
  subject_id: string
  object_id: string
}

export type DeletedEntityRelation = DeletedPair | DeletedFollow

export type DeletedFollow = DeletedPair & {
  outbound_activitypub_follow_activity_id: string
}

export function appendDeletedRelationReturning(
  query: SQLStatement,
  relation: EntityRelationMetadata,
): void {
  query.append(sql` RETURNING subject_id, object_id`)
  if (relation.table_name === 'relation__user__follow__user') {
    query.append(sql`, outbound_activitypub_follow_activity_id`)
  }
}

export function getDeletedFollowPairs(
  deletedRelations: DeletedEntityRelation[],
): DeletedFollowPair[] {
  return deletedRelations
    .filter((row): row is DeletedFollow => 'outbound_activitypub_follow_activity_id' in row)
    .map(row => ({
      subjectId: row.subject_id,
      objectId: row.object_id,
      activityPubUndoIdentity: {
        originalActivityId: row.outbound_activitypub_follow_activity_id,
        undoActivityId: getUndoFollowActivityId(row.outbound_activitypub_follow_activity_id),
      },
    }))
}
