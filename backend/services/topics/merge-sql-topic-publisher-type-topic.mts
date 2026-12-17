import type { TransactionQuery } from '@data-stores/psql'
import type { TopicMergeRelationWorkItem } from './merge-relation-page-types.mts'

export const topicPublisherTypeTopic = {
  sources: [
    function byObject(query: TransactionQuery, values: [string, string | null, number]) {
      return query<{ subject_id: string; object_id: string }>(
        `/* selectSourceRelation */
    SELECT subject_id, object_id FROM relation__topic__publisher_type__topic WHERE object_id = $1::uuid
      AND subject_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    ORDER BY subject_id LIMIT $3::integer`,
        values,
      )
    },
    function bySubject(query: TransactionQuery, values: [string, string | null, number]) {
      return query<{ subject_id: string; object_id: string }>(
        `/* selectSourceRelation */
    SELECT subject_id, object_id FROM relation__topic__publisher_type__topic WHERE subject_id = $1::uuid
      AND object_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
    ORDER BY object_id LIMIT $3::integer`,
        values,
      )
    },
  ],
  cleanup(query: TransactionQuery, values: [string]) {
    return query(
      `/* processTopicMergeRelationPage cleanup */ DELETE FROM topic_merge_topic_publisher_type_topic_parent_mappings WHERE operation_id = $1::uuid`,
      values,
    )
  },
  parents(query: TransactionQuery, values: [string]) {
    return query<TopicMergeRelationWorkItem>(
      `/* processTopicMergeRelationPage parents */
    SELECT priority, old_subject_id, old_relation_id, next_subject_id, next_relation_id
    FROM topic_merge_topic_publisher_type_topic_parent_mappings WHERE operation_id = $1::uuid ORDER BY priority LIMIT 4`,
      values,
    )
  },
  effects(query: TransactionQuery, values: [string]) {
    return query<TopicMergeRelationWorkItem>(
      `/* readTopicMergeRelationEffectTargets */
    SELECT priority, old_subject_id, old_relation_id, next_subject_id, next_relation_id
    FROM topic_merge_topic_publisher_type_topic_parent_mappings WHERE operation_id = $1::uuid ORDER BY priority LIMIT 4`,
      values,
    )
  },
}
