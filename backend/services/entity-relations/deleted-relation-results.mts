import type { EntityRelationMetadata } from './metadata.mts'
import type { DeletedFollowPair } from './enqueue-undo-follow-side-effects.mts'

export type DeletedEntityRelation = {
  subject_id: string
  object_id: string
}

export function getDeletedFollowPairs(
  relation: Pick<EntityRelationMetadata, 'table_name'>,
  deletedRelations: DeletedEntityRelation[],
): DeletedFollowPair[] {
  if (relation.table_name !== 'relation__user__follow__user') return []
  return deletedRelations.map(row => ({ subjectId: row.subject_id, objectId: row.object_id }))
}
