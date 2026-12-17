import { relationQueries } from './merge-relation-queries.mts'
import type { TransactionQuery } from '@data-stores/psql'
import {
  topicMergeRelationWorkTables,
  type TopicMergeRelationTable,
  type TopicMergeRelationWorkItem,
} from './merge-relation-page-types.mts'

type ChildPage = { cursor: string | null; hasMore: boolean }
function childPage(rows: { id: string }[], cursor: string | null, limit: number): ChildPage {
  return { cursor: rows.at(-1)?.id ?? cursor, hasMore: rows.length === limit }
}

/** Freeze each author's winning original parent before any history is reparented. */
export async function captureRelationVoteOwners(
  query: TransactionQuery,
  table: TopicMergeRelationTable,
  operationId: string,
  parent: TopicMergeRelationWorkItem,
  cursor: string | null,
  limit: number,
): Promise<ChildPage> {
  if (!parent.next_relation_id) return { cursor, hasMore: false }
  // Each relation has its own vote partition and matching generated owner scratch table.
  const { owners } = topicMergeRelationWorkTables(table)
  const { rows } = await query<{ id: string }>(
    `/* captureRelationVoteOwners */
    WITH page AS MATERIALIZED (
      SELECT id, user_id, score FROM ${table}__votes
      WHERE entity_relation_id = $2::uuid AND subject_id = $3::uuid
        AND id > COALESCE($4::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
      ORDER BY id LIMIT $5::integer
    ), latest AS (SELECT DISTINCT ON (user_id) user_id, id, score FROM page ORDER BY user_id, id DESC),
    captured AS (INSERT INTO ${owners} (operation_id, user_id, priority, cursor_vote_id, score)
      SELECT $1::uuid, user_id, $6::smallint, id, score FROM latest WHERE TRUE
      ON CONFLICT (operation_id, user_id) DO UPDATE SET priority = EXCLUDED.priority,
        cursor_vote_id = EXCLUDED.cursor_vote_id, score = EXCLUDED.score
      WHERE EXCLUDED.priority < ${owners}.priority
        OR (EXCLUDED.priority = ${owners}.priority AND EXCLUDED.cursor_vote_id > ${owners}.cursor_vote_id)
      RETURNING user_id)
    SELECT id FROM page ORDER BY id`,
    [operationId, parent.old_relation_id, parent.old_subject_id, cursor, limit, parent.priority],
  )
  return childPage(rows, cursor, limit)
}

/** Keep every event from the winning original parent, including retractions and old history. */
export async function settleRelationVotes(
  query: TransactionQuery,
  table: TopicMergeRelationTable,
  operationId: string,
  parent: TopicMergeRelationWorkItem,
  cursor: string | null,
  limit: number,
  finalTransfer: boolean,
): Promise<ChildPage> {
  const { rows } = await relationQueries[topicMergeRelationWorkTables(table).work].settleVotes(
    query,
    [
      operationId,
      parent.old_relation_id,
      parent.old_subject_id,
      cursor,
      limit,
      parent.priority,
      parent.next_relation_id,
      finalTransfer,
      parent.next_subject_id,
    ],
  )
  return childPage(rows, cursor, limit)
}

/** Consume the owner scratch in bounded author pages and rebuild the exact current election. */
export async function applyRelationMetrics(
  query: TransactionQuery,
  table: TopicMergeRelationTable,
  operationId: string,
  parent: TopicMergeRelationWorkItem,
  cursor: string | null,
  limit: number,
): Promise<ChildPage> {
  const { rows } = await relationQueries[topicMergeRelationWorkTables(table).work].applyMetrics(
    query,
    [operationId, cursor, limit, parent.next_subject_id, parent.next_relation_id],
  )
  return childPage(rows, cursor, limit)
}
