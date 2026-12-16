import { write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql from 'sql-template-strings'
import { writeCommunityMembershipMutation } from '../members/write-membership.mts'
import { invalidateCommunityMemberUserMetrics } from '../members/invalidate-user-metrics.mts'

export async function recordCommunityBanReconciliation(
  communityId: string,
  userId: string,
  options: { query: TransactionQuery },
): Promise<string> {
  const { rows } = await write<{ id: string }>(
    sql`/* recordCommunityBanReconciliation */
    INSERT INTO community_ban_reconciliations (community_id, user_id)
    VALUES (${communityId}, ${userId}) RETURNING id`,
    options,
  )
  return rows[0]!.id
}

export async function processCommunityBanReconciliation(id?: string): Promise<boolean> {
  const workId = id
    ? sql`${id}`
    : sql`(
      -- cross-partition: recovery must find the oldest pending event across all ID ranges
      SELECT id FROM community_ban_reconciliations ORDER BY id LIMIT 1
    )`
  const {
    rows: [result],
  } = await writeCommunityMembershipMutation<{
    community_id: string
    user_id: string
    removed: boolean
  }>(
    sql`/* processCommunityBanReconciliation */
    WITH work AS (
      DELETE FROM community_ban_reconciliations WHERE id = `.append(workId).append(sql`
      RETURNING community_id, user_id
    ), removed AS (
      UPDATE community_members AS member
      SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ban.banned_by_id
      FROM work
      CROSS JOIN LATERAL (
        SELECT banned_by_id FROM community_bans
        WHERE community_id = work.community_id AND user_id = work.user_id
          AND lifted_at IS NULL
          AND COALESCE(expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
        ORDER BY COALESCE(expires_at, 'infinity'::timestamptz), id
        LIMIT 1
      ) AS ban
      WHERE member.community_id = work.community_id AND member.user_id = work.user_id
        AND member.removed_at IS NULL AND member.role = 'member'
      RETURNING member.id
    )
    SELECT community_id, user_id, EXISTS (SELECT 1 FROM removed) AS removed FROM work
    `),
    ([row]) =>
      row?.removed
        ? { userIds: [row.user_id], communityIds: [row.community_id] }
        : { userIds: [], communityIds: [] },
  )
  if (result?.removed) await invalidateCommunityMemberUserMetrics(result.user_id)
  return result !== undefined
}
