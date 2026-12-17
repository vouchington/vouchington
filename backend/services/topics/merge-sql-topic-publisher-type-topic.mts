import type { TransactionQuery } from '@data-stores/psql'
import type { CompanionRow, TopicMergeRelationWorkItem } from './merge-relation-page-types.mts'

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
  companions(query: TransactionQuery, values: [number[], string[], string[]]) {
    return query<CompanionRow>(
      `/* inspectElectedTopicRelationGroups */ WITH requested(group_index, subject_id, object_id) AS (
      SELECT * FROM unnest($1::integer[], $2::uuid[], $3::uuid[])
    ) SELECT requested.group_index, companion.id, companion.subject_id,
      companion.object_id, companion.deleted_at FROM requested
    CROSS JOIN LATERAL (
      SELECT id, subject_id, object_id, deleted_at FROM relation__topic__publisher_type__topic
      WHERE subject_id = requested.subject_id AND object_id = requested.object_id
      ORDER BY id LIMIT 1
    ) companion`,
      values,
    )
  },
  deleteLosers(query: TransactionQuery, values: [string[], string[]]) {
    return query(
      `/* processTopicMergeRelationPage delete losers */ DELETE FROM relation__topic__publisher_type__topic relation
      USING unnest($1::uuid[], $2::uuid[]) loser(subject_id, id)
      WHERE relation.subject_id = loser.subject_id AND relation.id = loser.id`,
      values,
    )
  },
  deleteSelf(query: TransactionQuery, values: [string, string]) {
    return query(
      `/* processTopicMergeRelationPage self cleanup */
        DELETE FROM relation__topic__publisher_type__topic WHERE subject_id = $1::uuid AND id = $2::uuid`,
      values,
    )
  },
  deleteAnchor(query: TransactionQuery, values: [string, string]) {
    return query(
      `/* processTopicMergeRelationPage old anchor */ DELETE FROM relation__topic__publisher_type__topic
        WHERE subject_id = $1::uuid AND id = $2::uuid`,
      values,
    )
  },
  cleanup(query: TransactionQuery, values: [string]) {
    return query(
      `/* processTopicMergeRelationPage cleanup */ DELETE FROM topic_merge_topic_publisher_type_topic_parent_mappings WHERE operation_id = $1::uuid`,
      values,
    )
  },
  createParent(query: TransactionQuery, values: [string, string, string, string, string]) {
    return query(
      // ast-grep-ignore: no-relation-insert-sql-outside-entity-relations -- This elected relation is not a bookmark. The merge must insert the parent and remap its votes in one statement.
      `/* createFinalRelationParent */
    WITH original AS MATERIALIZED (SELECT id, subject_id, object_id, created_at, created_by_id, deleted_at, deleted_by_id, CASE WHEN subject_id = $4::uuid THEN $5::uuid ELSE subject_id END AS next_subject, CASE WHEN object_id = $4::uuid THEN $5::uuid ELSE object_id END AS next_object
      FROM relation__topic__publisher_type__topic WHERE subject_id = $2::uuid AND id = $3::uuid LIMIT 1),
    inserted AS (INSERT INTO relation__topic__publisher_type__topic (id, subject_id, object_id, created_at, created_by_id, deleted_at, deleted_by_id)
      SELECT uuidv7(), next_subject, next_object, created_at, created_by_id, deleted_at, deleted_by_id
      FROM original WHERE next_subject <> subject_id OR next_object <> object_id
      RETURNING subject_id, id),
    target AS (SELECT subject_id, id FROM inserted UNION ALL SELECT subject_id, id FROM original
      WHERE next_subject = subject_id AND next_object = object_id)
    UPDATE topic_merge_topic_publisher_type_topic_parent_mappings SET next_subject_id = target.subject_id, next_relation_id = target.id
    FROM target WHERE operation_id = $1::uuid`,
      values,
    )
  },
  resetMetrics(query: TransactionQuery, values: [string]) {
    return query(
      `/* createFinalRelationParent reset metrics */ UPDATE relation__topic__publisher_type__topic SET
    votes_score_up = 0, votes_score_none = 0, votes_score_down = 0,
    votes_count_up = 0, votes_count_none = 0, votes_count_down = 0
    WHERE subject_id = (SELECT next_subject_id FROM topic_merge_topic_publisher_type_topic_parent_mappings WHERE operation_id = $1::uuid AND priority = 1)
      AND id = (SELECT next_relation_id FROM topic_merge_topic_publisher_type_topic_parent_mappings WHERE operation_id = $1::uuid AND priority = 1)`,
      values,
    )
  },
  settleVotes(
    query: TransactionQuery,
    values: [
      string,
      string,
      string,
      string | null,
      number,
      number,
      string | null,
      boolean,
      string | null,
    ],
  ) {
    return query<{ id: string }>(
      `/* settleRelationVotes */
    WITH page AS MATERIALIZED (
      SELECT id, user_id FROM relation__topic__publisher_type__topic__votes
      WHERE entity_relation_id = $2::uuid AND subject_id = $3::uuid
        AND id > COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY id LIMIT $5::integer
    ), classified AS MATERIALIZED (
      SELECT page.id, ($7::uuid IS NOT NULL AND ($8::boolean OR owner.priority = $6::smallint)) AS keep
      FROM page LEFT JOIN topic_merge_topic_publisher_type_topic_vote_owners owner ON owner.operation_id = $1::uuid AND owner.user_id = page.user_id
    ), removed AS (DELETE FROM relation__topic__publisher_type__topic__votes votes USING classified
      WHERE votes.entity_relation_id = $2::uuid AND votes.subject_id = $3::uuid
        AND votes.id = classified.id AND NOT COALESCE(classified.keep, false) RETURNING votes.id),
    moved AS (UPDATE relation__topic__publisher_type__topic__votes votes SET subject_id = $9::uuid, entity_relation_id = $7::uuid
      FROM classified WHERE votes.entity_relation_id = $2::uuid AND votes.subject_id = $3::uuid
        AND votes.id = classified.id AND classified.keep
        AND (votes.entity_relation_id <> $7::uuid OR votes.subject_id <> $9::uuid) RETURNING votes.id)
    SELECT id FROM page ORDER BY id`,
      values,
    )
  },
  applyMetrics(
    query: TransactionQuery,
    values: [string, string | null, number, string | null, string | null],
  ) {
    return query<{ id: string }>(
      `/* applyRelationMetrics */
    WITH page AS MATERIALIZED (
      SELECT user_id, score FROM topic_merge_topic_publisher_type_topic_vote_owners WHERE operation_id = $1::uuid
        AND user_id > COALESCE($2::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY user_id LIMIT $3::integer
    ), totals AS (
      SELECT COALESCE(sum(users.vote_weight) FILTER (WHERE page.score > 0), 0) AS score_up,
        0::double precision AS score_none,
        COALESCE(sum(users.vote_weight) FILTER (WHERE page.score < 0), 0) AS score_down,
        count(*) FILTER (WHERE page.score > 0)::integer AS count_up,
        0::integer AS count_none,
        count(*) FILTER (WHERE page.score < 0)::integer AS count_down
      FROM page JOIN users ON users.id = page.user_id AND users.deleted_at IS NULL
    ), applied AS (UPDATE relation__topic__publisher_type__topic relation SET votes_score_up = relation.votes_score_up + totals.score_up,
      votes_score_none = relation.votes_score_none + totals.score_none,
      votes_score_down = relation.votes_score_down + totals.score_down,
      votes_count_up = relation.votes_count_up + totals.count_up,
      votes_count_none = relation.votes_count_none + totals.count_none,
      votes_count_down = relation.votes_count_down + totals.count_down
      FROM totals WHERE relation.subject_id = $4::uuid AND relation.id = $5::uuid RETURNING relation.id),
    removed AS (DELETE FROM topic_merge_topic_publisher_type_topic_vote_owners owner USING page
      WHERE owner.operation_id = $1::uuid AND owner.user_id = page.user_id RETURNING owner.user_id)
    SELECT user_id AS id FROM page ORDER BY user_id`,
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
