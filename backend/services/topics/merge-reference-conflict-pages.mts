import type { TransactionQuery } from '@data-stores/psql'
import type { MergeReferenceTable } from './merge-reference-sql.mts'
import {
  deleteLosingBookmark,
  moveBookmark,
  type TopicMergeBookmarkTableName,
} from './merge-bookmark-writes.mts'
import { evictOwnerMetricsAfterWrite } from '@services/entity-relations/owner-metrics-eviction'
import { evictTopicHierarchyAfterWrite } from '@services/entity-relations/topic-hierarchy-eviction'

export async function processTopicMergeClaimReferencePage(
  query: TransactionQuery,
  sourceId: string,
  destinationId: string,
  limit: number,
): Promise<number> {
  // lock-reason: prevents: detaching moderator history or deleting a claim based on a stale merge winner; writer: revokeTopicClaim
  const { rows } = await query<{ id: string; loser_id: string | null }>(
    `/* processTopicMergeClaimPage select */ SELECT s.id,
      CASE WHEN d.id IS NULL THEN NULL WHEN s.verified_at IS NOT NULL AND d.verified_at IS NULL THEN d.id ELSE s.id END AS loser_id
      FROM topic_claims s LEFT JOIN topic_claims d ON d.topic_id = $2::uuid AND d.claimant_user_id = s.claimant_user_id
        AND d.rejected_at IS NULL AND d.revoked_at IS NULL AND s.rejected_at IS NULL AND s.revoked_at IS NULL
      WHERE s.topic_id = $1::uuid ORDER BY s.id LIMIT 1 FOR UPDATE OF s`,
    [sourceId, destinationId],
  )
  const row = rows[0]
  if (!row) return 0
  if (row.loser_id) {
    const { rowCount } = await query(
      `/* processTopicMergeClaimPage history */ WITH page AS MATERIALIZED (
      SELECT id FROM moderator_actions WHERE topic_claim_id = $1::uuid ORDER BY id LIMIT $2
    ) UPDATE moderator_actions SET topic_claim_id = NULL FROM page
      WHERE moderator_actions.id = page.id AND moderator_actions.topic_claim_id = $1::uuid`,
      [row.loser_id, limit],
    )
    if (rowCount) return rowCount
    await query(
      `/* processTopicMergeClaimPage delete */ DELETE FROM topic_claims WHERE id = $1::uuid`,
      [row.loser_id],
    )
  }
  if (row.loser_id !== row.id)
    await query(
      `/* processTopicMergeClaimPage move */ UPDATE topic_claims SET topic_id = $2::uuid WHERE id = $1::uuid`,
      [row.id, destinationId],
    )
  return 1
}

export async function processTopicMergeBookmarkReferencePage(
  query: TransactionQuery,
  reference: MergeReferenceTable<TopicMergeBookmarkTableName>,
  sourceId: string,
  destinationId: string,
): Promise<number> {
  // The relation inventory determines whether the subject, object or both endpoints move.
  const { table, columns: topicColumns } = reference
  const map = (column: string) =>
    topicColumns.includes(column)
      ? `CASE WHEN s.${column} = $1::uuid THEN $2::uuid ELSE s.${column} END`
      : `s.${column}`
  // lock-reason: prevents: choosing the surviving bookmark from a superseded source deletion state; writer: bookmarkEntity
  const { rows } = await query<{
    subject_id: string
    object_id: string
    next_subject: string
    next_object: string
    destination_exists: boolean
    source_wins: boolean
  }>(
    `/* processTopicMergeBookmarkPage select */ WITH source AS MATERIALIZED (
      SELECT s.subject_id, s.object_id, s.deleted_at FROM ${table} s WHERE ${topicColumns.map(column => `s.${column} = $1::uuid`).join(' OR ')} LIMIT 1 FOR UPDATE
    ) SELECT s.subject_id,s.object_id,${map('subject_id')} AS next_subject,${map('object_id')} AS next_object,
      d.subject_id IS NOT NULL AS destination_exists,
      s.deleted_at IS NULL AND d.deleted_at IS NOT NULL AS source_wins
      FROM source s LEFT JOIN ${table} d ON d.subject_id = ${map('subject_id')} AND d.object_id = ${map('object_id')}`,
    [sourceId, destinationId],
  )
  const row = rows[0]
  if (!row) return 0
  // Every branch below changes which topics these edges connect, on both sides of the move.
  await evictTopicHierarchyAfterWrite(query, table, [
    row.subject_id,
    row.object_id,
    row.next_subject,
    row.next_object,
  ])
  // Only source-incident rows are selected. A parent edge pointing at the merge
  // destination would become a self-relation; leave any existing destination
  // self-relation alone.
  if (table === 'relation__topic__parent__topic' && row.next_subject === row.next_object) {
    await query(
      `/* processTopicMergeBookmarkPage self relation */ DELETE FROM relation__topic__parent__topic
      WHERE subject_id = $1::uuid AND object_id = $2::uuid`,
      [row.subject_id, row.object_id],
    )
    return 1
  }
  if (row.destination_exists)
    await deleteLosingBookmark(
      query,
      table,
      row.source_wins ? [row.next_subject, row.next_object] : [row.subject_id, row.object_id],
    )
  if (!row.destination_exists || row.source_wins)
    await moveBookmark(query, table, [
      row.subject_id,
      row.object_id,
      row.next_subject,
      row.next_object,
    ])
  // A user who had both topics bookmarked now has one, so their own profile counts change.
  if (table.startsWith('relation__user__'))
    await evictOwnerMetricsAfterWrite(query, table, [row.subject_id])
  return 1
}
