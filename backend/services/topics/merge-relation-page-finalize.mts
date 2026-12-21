import { relationQueries } from './merge-relation-queries.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { relationReferences } from './merge-relations.mts'
import { applyRelationMetrics, settleRelationVotes } from './merge-relation-children.mts'
import {
  electedRelations,
  initialTopicMergeRelationCursor,
  type TopicMergeRelationCursor,
  type TopicMergeRelationWorkItem,
} from './merge-relation-page-types.mts'

// Finalization must use the same generated parent and mapping tables as the capture phase.
export async function processTopicMergeRelationFinalizationPage(
  query: TransactionQuery,
  table: keyof typeof relationReferences,
  operationId: string,
  parents: TopicMergeRelationWorkItem[],
  sourceId: string,
  destinationId: string,
  cursor: TopicMergeRelationCursor,
  limit: number,
): Promise<{ cursor: TopicMergeRelationCursor; hasMore: boolean }> {
  const relation = electedRelations.find(item => item.table === table)
  if (!relation) throw new TypeError('Invalid elected relation')
  const anchor = parents[0]!
  if (cursor.phase === 3) {
    // Every child was independently drained before deleting a parent. Retained old FKs survive.
    const losers = parents.slice(1)
    await query(
      `/* processTopicMergeRelationPage delete losers */ DELETE FROM ${relation.table} relation
      USING unnest($1::uuid[], $2::uuid[]) loser(subject_id, id)
      WHERE relation.subject_id = loser.subject_id AND relation.id = loser.id`,
      [losers.map(parent => parent.old_subject_id), losers.map(parent => parent.old_relation_id)],
    )
    if (!anchor.next_relation_id) {
      await query(
        `/* processTopicMergeRelationPage self cleanup */
        DELETE FROM ${relation.table} WHERE subject_id = $1::uuid AND id = $2::uuid`,
        [anchor.old_subject_id, anchor.old_relation_id],
      )
      return { cursor: { ...initialTopicMergeRelationCursor, phase: 6 }, hasMore: true }
    }
    await createFinalRelationParent(query, table, operationId, anchor, sourceId, destinationId)
    return { cursor: { ...initialTopicMergeRelationCursor, phase: 4 }, hasMore: true }
  }
  if (cursor.phase === 4) {
    const page = await settleRelationVotes(
      query,
      table,
      operationId,
      anchor,
      cursor.rowId,
      limit,
      true,
    )
    return {
      cursor: { ...cursor, phase: page.hasMore ? 4 : 5, rowId: page.hasMore ? page.cursor : null },
      hasMore: true,
    }
  }
  if (cursor.phase === 5) {
    const page = await applyRelationMetrics(query, table, operationId, anchor, cursor.rowId, limit)
    return {
      cursor: { ...cursor, phase: page.hasMore ? 5 : 6, rowId: page.hasMore ? page.cursor : null },
      hasMore: true,
    }
  }
  if (cursor.phase === 6) {
    if (anchor.old_relation_id !== anchor.next_relation_id)
      await query(
        `/* processTopicMergeRelationPage old anchor */ DELETE FROM ${relation.table}
        WHERE subject_id = $1::uuid AND id = $2::uuid`,
        [anchor.old_subject_id, anchor.old_relation_id],
      )
    return { cursor: { ...initialTopicMergeRelationCursor, phase: 7 }, hasMore: true }
  }
  if (cursor.phase !== 7) throw new Error('Invalid topic relation merge phase')
  // The owner scratch is empty after metric pages. Four mapping rows are the finite control set.
  await relationQueries[relation.work].cleanup(query, [operationId])
  return { cursor: initialTopicMergeRelationCursor, hasMore: true }
}

async function createFinalRelationParent(
  query: TransactionQuery,
  table: keyof typeof relationReferences,
  operationId: string,
  anchor: TopicMergeRelationWorkItem,
  sourceId: string,
  destinationId: string,
) {
  const relation = electedRelations.find(item => item.table === table)
  if (!relation) throw new TypeError('Invalid elected relation')
  await query(
    `/* createFinalRelationParent */
    WITH original AS MATERIALIZED (SELECT id, subject_id, object_id, created_at, created_by_id, deleted_at, deleted_by_id, ${relation.endpoint !== 'object' ? 'CASE WHEN subject_id = $4::uuid THEN $5::uuid ELSE subject_id END' : 'subject_id'} AS next_subject, ${relation.endpoint !== 'subject' ? 'CASE WHEN object_id = $4::uuid THEN $5::uuid ELSE object_id END' : 'object_id'} AS next_object
      FROM ${relation.table} WHERE subject_id = $2::uuid AND id = $3::uuid LIMIT 1),
    inserted AS (INSERT INTO ${relation.table} (id, subject_id, object_id, created_at, created_by_id, deleted_at, deleted_by_id)
      SELECT uuidv7(), next_subject, next_object, created_at, created_by_id, deleted_at, deleted_by_id
      FROM original WHERE next_subject <> subject_id OR next_object <> object_id
      RETURNING subject_id, id),
    target AS (SELECT subject_id, id FROM inserted UNION ALL SELECT subject_id, id FROM original
      WHERE next_subject = subject_id AND next_object = object_id)
    UPDATE ${relation.work} SET next_subject_id = target.subject_id, next_relation_id = target.id
    FROM target WHERE operation_id = $1::uuid`,
    [operationId, anchor.old_subject_id, anchor.old_relation_id, sourceId, destinationId],
  )
  await query(
    `/* createFinalRelationParent reset metrics */ UPDATE ${relation.table} SET
    votes_score_up = 0, votes_score_none = 0, votes_score_down = 0,
    votes_count_up = 0, votes_count_none = 0, votes_count_down = 0
    WHERE subject_id = (SELECT next_subject_id FROM ${relation.work} WHERE operation_id = $1::uuid AND priority = 1)
      AND id = (SELECT next_relation_id FROM ${relation.work} WHERE operation_id = $1::uuid AND priority = 1)`,
    [operationId],
  )
}
