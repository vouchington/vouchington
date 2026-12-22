import type { TransactionQuery } from '@data-stores/psql'
import {
  electedRelations,
  type TopicMergeRelationMappingTable,
  type TopicMergeRelationWorkItem,
} from './merge-relation-page-types.mts'
import { relationReferences } from './merge-relations.mts'

const directions = [
  { column: 'object_id', other: 'subject_id' },
  { column: 'subject_id', other: 'object_id' },
] as const

export function relationQueries(work: TopicMergeRelationMappingTable) {
  const relation = electedRelations.find(item => item.work === work)
  if (!relation) throw new TypeError(`Unknown mapping table: ${work}`)
  return {
    sources: relationReferences[relation.table].map(column => {
      const direction = directions.find(item => item.column === column)
      if (!direction) throw new TypeError('Unknown relation column')
      return (query: TransactionQuery, values: [string, string | null, number]) =>
        query<{ subject_id: string; object_id: string }>(
          `/* selectSourceRelation */
    SELECT subject_id, object_id FROM ${relation.table} WHERE ${direction.column} = $1::uuid
      AND ${direction.other} > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    ORDER BY ${direction.other} LIMIT $3::integer`,
          values,
        )
    }),
    cleanup(query: TransactionQuery, values: [string]) {
      return query(
        `/* processTopicMergeRelationPage cleanup */ DELETE FROM ${relation.work} WHERE operation_id = $1::uuid`,
        values,
      )
    },
    parents(query: TransactionQuery, values: [string]) {
      return query<TopicMergeRelationWorkItem>(
        `/* processTopicMergeRelationPage parents */
    SELECT priority, old_subject_id, old_relation_id, next_subject_id, next_relation_id
    FROM ${relation.work} WHERE operation_id = $1::uuid ORDER BY priority LIMIT 4`,
        values,
      )
    },
    effects(query: TransactionQuery, values: [string]) {
      return query<TopicMergeRelationWorkItem>(
        `/* readTopicMergeRelationEffectTargets */
    SELECT priority, old_subject_id, old_relation_id, next_subject_id, next_relation_id
    FROM ${relation.work} WHERE operation_id = $1::uuid ORDER BY priority LIMIT 4`,
        values,
      )
    },
  }
}
