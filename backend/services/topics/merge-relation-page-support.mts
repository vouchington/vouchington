import type { TransactionQuery } from '@data-stores/psql'
import { relationReferences } from './merge-relations.mts'
import { createEntityRelationElectionTarget } from '@services/elections-votes/entity-relation/target'
import {
  topicMergeRelationWorkTables,
  type TopicMergeRelationCursor,
  type TopicMergeRelationWorkItem,
} from './merge-relation-page-types.mts'

export async function selectSourceRelation(
  query: TransactionQuery,
  table: keyof typeof relationReferences,
  sourceId: string,
  cursor: TopicMergeRelationCursor,
  limit: number,
) {
  const columns: readonly string[] = relationReferences[table]
  const column = columns[cursor.columnPosition]!
  const other = column === 'subject_id' ? 'object_id' : 'subject_id'
  // Effects repeatedly drain the first indexed source group.
  return query<{ subject_id: string; object_id: string }>(
    `/* selectSourceRelation */
    SELECT subject_id, object_id FROM ${table} WHERE ${column} = $1::uuid
      AND ${other} > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    ORDER BY ${other} LIMIT $3::integer`,
    [sourceId, other === 'subject_id' ? cursor.subjectId : cursor.objectId, limit],
  )
}

/** Read after the phase-8 deletion commit; admit these idempotent effects before phase-9 cleanup. */
export async function readTopicMergeRelationEffectTargets(
  query: TransactionQuery,
  operationId: string,
  tablePosition: number,
) {
  const table = Object.keys(relationReferences)[tablePosition] as keyof typeof relationReferences
  // The cursor resumes the generated mapping table belonging to this relation.
  const { work } = topicMergeRelationWorkTables(table)
  const { rows } = await query<TopicMergeRelationWorkItem>(
    `/* readTopicMergeRelationEffectTargets */
    SELECT priority, old_subject_id, old_relation_id, next_subject_id, next_relation_id
    FROM ${work} WHERE operation_id = $1::uuid ORDER BY priority LIMIT 4`,
    [operationId],
  )
  const original = rows.map(row => createEntityRelationElectionTarget(row.old_relation_id, table))
  const nextId = rows[0]?.next_relation_id
  return nextId ? [...original, createEntityRelationElectionTarget(nextId, table)] : original
}
