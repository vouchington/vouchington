import type { TransactionQuery } from '@data-stores/psql'
import { relationScans } from './merge-priority-relation-scans.mts'
import { cardScans } from './merge-priority-card-scans.mts'
import { programScans } from './merge-priority-program-scans.mts'
import { topicScans } from './merge-priority-topic-scans.mts'

// Every row here has more than one topic endpoint guarded by
// fn_ensure_active_topic_references. Each scan uses its endpoint index and raw
// primary key; no page walks the topic graph or all active operations.
// Positions are persisted in the merge cursor. Composite scans hide the cap from
// custom-plan costing so the planner keeps the endpoint index order.
const incidentScans = [...relationScans, ...cardScans, ...programScans, ...topicScans]

export const topicMergePriorityProbeCount = incidentScans.length

export async function processTopicMergePriorityPreflightPage(
  query: TransactionQuery,
  operationId: string,
  participantIds: readonly string[],
  position: number,
  cursorPageKey: string | null,
  cursorRowKey: string | null,
  limit: number,
): Promise<{
  hasMore: boolean
  cursorPageKey: string | null
  cursorRowKey: string | null
  conflict: boolean
}> {
  const scan = incidentScans[position]
  if (!scan) throw new RangeError('Invalid topic merge priority scan')
  if ((cursorPageKey === null) !== (cursorRowKey === null)) {
    throw new RangeError('Topic merge priority cursor must set both page and row keys')
  }
  const { rows } = await scan(query, participantIds, cursorPageKey, cursorRowKey, limit)
  const last = rows.at(-1)
  const endpointIds = [
    ...new Set(rows.flatMap(row => row.topic_ids.filter((id): id is string => id !== null))),
  ]
  const conflict =
    endpointIds.length > 0 && (await olderTopicMergeOwnsAny(query, operationId, endpointIds))
  return {
    hasMore: rows.length === limit,
    cursorPageKey: last?.page_key ?? cursorPageKey,
    cursorRowKey: last?.row_key ?? cursorRowKey,
    conflict,
  }
}

/** Active participant indexes bound each candidate endpoint lookup. */
export async function olderTopicMergeOwnsAny(
  query: TransactionQuery,
  operationId: string,
  endpointIds: readonly string[],
): Promise<boolean> {
  if (endpointIds.length === 0) return false
  // Endpoint order keeps each capped probe on its active index in a generic plan.
  const { rows } = await query<{ conflict: boolean }>(
    `/* olderTopicMergeOwnsAny */
    SELECT EXISTS (
      SELECT 1 FROM (
        SELECT owner.source_topic_id FROM topic_merge_operations owner
        WHERE owner.source_topic_id = ANY($2::uuid[])
          AND owner.completed_at IS NULL AND owner.failed_at IS NULL
          AND owner.admission_position < candidate.admission_position
        ORDER BY owner.source_topic_id
        LIMIT 1
      ) older_source
    ) OR EXISTS (
      SELECT 1 FROM (
        SELECT owner.destination_topic_id FROM topic_merge_operations owner
        WHERE owner.destination_topic_id = ANY($2::uuid[])
          AND owner.completed_at IS NULL AND owner.failed_at IS NULL
          AND owner.admission_position < candidate.admission_position
        ORDER BY owner.destination_topic_id
        LIMIT 1
      ) older_destination
    ) AS conflict
    FROM topic_merge_operations candidate
    WHERE candidate.id = $1::uuid`,
    [operationId, endpointIds],
  )
  return rows[0]?.conflict ?? false
}
