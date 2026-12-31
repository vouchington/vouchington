import { registerPostCommitAction, type QueryExecutor } from '@data-stores/psql'
import { getRegisteredBookmarkBloomHandler } from './bookmark-bloom-handler-registry.mts'
import type { EntityRelationMetadata } from './metadata.mts'
import type { EntityRelation } from './upsert-helpers-types.mts'

/**
 * For writers that may run in a caller's transaction: maintains after it commits, or now when there
 * is none. A failed add asks for a backfill, which must be able to read the relation.
 */
export async function maintainBookmarkBloomAfterWrite(
  query: QueryExecutor | undefined,
  relation: EntityRelationMetadata,
  relations: Pick<EntityRelation, 'subject_id' | 'object_id'>[],
): Promise<void> {
  if (!isUserBookmarkRelation(relation) || relations.length === 0) return
  const maintain = () => maintainBookmarkBloomForRelations(relation, relations)
  if (query) registerPostCommitAction(query, maintain)
  else await maintain()
}

export async function maintainBookmarkBloomForRelations(
  relation: EntityRelationMetadata,
  relations: Pick<EntityRelation, 'subject_id' | 'object_id'>[],
): Promise<void> {
  if (!isUserBookmarkRelation(relation)) return
  if (relations.length === 0) return

  // Group object IDs by subject_id (the bookmark owner) — handles multi-subject writes.
  const bySubject = new Map<string, string[]>()
  for (const r of relations) {
    const objectIds = bySubject.get(r.subject_id) ?? []
    objectIds.push(r.object_id)
    bySubject.set(r.subject_id, objectIds)
  }

  const handler = getRegisteredBookmarkBloomHandler()
  await Promise.all(
    [...bySubject.entries()].map(([subjectId, objectIds]) =>
      handler(subjectId, relation.table_name, objectIds),
    ),
  )
}

function isUserBookmarkRelation(relation: EntityRelationMetadata): boolean {
  return relation.is_bookmark && relation.subject_type === 'user' && relation.predicate !== 'read'
}
