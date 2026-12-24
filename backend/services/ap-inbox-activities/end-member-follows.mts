import { beginTransaction } from '@data-stores/psql'
import { evictOwnerMetricsAfterCommit } from '@services/entity-relations/owner-metrics-eviction'
import sql from 'sql-template-strings'

/** Ends one page of the remote follows of a member who left. Returns how many follows ended. */
export async function endRemoteFollowsOfMember(userId: string, limit: number): Promise<number> {
  await using query = await beginTransaction()
  const { rows } = await query<{
    subject_id: string
    cycle_id: string | null
  }>(sql`/* listRemoteFollowsOfMember */
    SELECT subject_id, inbound_follow_activity_row_id AS cycle_id
    FROM relation__remote_actor__follow__user
    WHERE object_id = ${userId} AND deleted_at IS NULL
    ORDER BY subject_id LIMIT ${limit}`)
  if (rows.length === 0) return 0
  const cycleIds = rows.flatMap(row => row.cycle_id ?? [])
  // Cycles before relations, in the order an Undo writes them, so the two cannot deadlock.
  await query(sql`/* endMemberFollowCycles */ UPDATE activitypub_remote_follow_activities
    SET undone_at = clock_timestamp()
    WHERE id = ANY(${cycleIds}::uuid[]) AND undone_at IS NULL`)
  await query(sql`/* endRemoteFollowsOfMember */ UPDATE relation__remote_actor__follow__user
    SET deleted_at = NOW(), deleted_by_id = NULL
    WHERE object_id = ${userId} AND subject_id = ANY(${rows.map(row => row.subject_id)}::uuid[])
      AND deleted_at IS NULL
      AND (inbound_follow_activity_row_id IS NULL
        OR inbound_follow_activity_row_id = ANY(${cycleIds}::uuid[]))`)
  evictOwnerMetricsAfterCommit(
    query,
    'relation__remote_actor__follow__user',
    rows.map(row => ({ subject_id: row.subject_id, object_id: userId })),
  )
  await query.commit()
  return rows.length
}
