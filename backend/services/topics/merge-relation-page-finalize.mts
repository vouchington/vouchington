import { relationQueries } from './merge-relation-queries.mts'
import type { TransactionQuery } from '@data-stores/psql'
import { relationReferences } from './merge-relations.mts'
import { applyRelationMetrics, settleRelationVotes } from './merge-relation-children.mts'
import {
  initialTopicMergeRelationCursor,
  type TopicMergeRelationCursor,
  type TopicMergeRelationMappingTable,
  type TopicMergeRelationWorkItem,
} from './merge-relation-page-types.mts'

// Finalization must use the same generated parent and mapping tables as the capture phase.
export async function processTopicMergeRelationFinalizationPage(
  query: TransactionQuery,
  table: keyof typeof relationReferences,
  work: TopicMergeRelationMappingTable,
  operationId: string,
  parents: TopicMergeRelationWorkItem[],
  sourceId: string,
  destinationId: string,
  cursor: TopicMergeRelationCursor,
  limit: number,
): Promise<{ cursor: TopicMergeRelationCursor; hasMore: boolean }> {
  const anchor = parents[0]!
  if (cursor.phase === 3) {
    // Every child was independently drained before deleting a parent. Retained old FKs survive.
    const losers = parents.slice(1)
    await relationQueries[work].deleteLosers(query, [
      losers.map(parent => parent.old_subject_id),
      losers.map(parent => parent.old_relation_id),
    ])
    if (!anchor.next_relation_id) {
      await relationQueries[work].deleteSelf(query, [anchor.old_subject_id, anchor.old_relation_id])
      return { cursor: { ...initialTopicMergeRelationCursor, phase: 6 }, hasMore: true }
    }
    await createFinalRelationParent(query, work, operationId, anchor, sourceId, destinationId)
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
      await relationQueries[work].deleteAnchor(query, [
        anchor.old_subject_id,
        anchor.old_relation_id,
      ])
    return { cursor: { ...initialTopicMergeRelationCursor, phase: 7 }, hasMore: true }
  }
  if (cursor.phase !== 7) throw new Error('Invalid topic relation merge phase')
  // The owner scratch is empty after metric pages. Four mapping rows are the finite control set.
  await relationQueries[work].cleanup(query, [operationId])
  return { cursor: initialTopicMergeRelationCursor, hasMore: true }
}

async function createFinalRelationParent(
  query: TransactionQuery,
  work: TopicMergeRelationMappingTable,
  operationId: string,
  anchor: TopicMergeRelationWorkItem,
  sourceId: string,
  destinationId: string,
) {
  await relationQueries[work].createParent(query, [
    operationId,
    anchor.old_subject_id,
    anchor.old_relation_id,
    sourceId,
    destinationId,
  ])
  await relationQueries[work].resetMetrics(query, [operationId])
}
