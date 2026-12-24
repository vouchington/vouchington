import { beginTransaction, write } from '@data-stores/psql'
import type { TransactionQuery } from '@data-stores/psql/types'
import sql, { type SQLStatement } from 'sql-template-strings'
import { enqueueRequiredOnCommunityAgentPromptsDeactivated } from '@queues/entity-listeners/enqueues'
import { isAdminUser } from '@services/users/authorization'
import { getPrivateUserByAny } from '@services/users/get'
import { deleteCommunitySlot } from '../delete-community-slot.mts'
import type { CommunityMemberRole } from '../types.mts'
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

/**
 * Removes the membership a ban missed, then consumes the event. An event that owes agent prompt
 * cleanup is kept until that job is admitted, so a crash or a failed enqueue leaves it for the
 * sweep, which recognizes the debt from allocated prompts held without a moderator or owner role,
 * whether or not the ban is still active.
 */
export async function processCommunityBanReconciliation(id?: string): Promise<boolean> {
  const selectWork = id
    ? sql`WHERE id = ${id}`
    : sql`
      -- cross-partition: recovery must find the oldest pending event across all ID ranges
      ORDER BY id LIMIT 1`
  const work = await applyCommunityBanReconciliation(selectWork)
  if (!work) return false
  if (work.removed_role) await invalidateCommunityMemberUserMetrics(work.user_id)
  if (!work.owes_prompt_cleanup) return true

  // Administrators may create and allocate prompts without a community role, so only the removal
  // of a moderator role takes theirs.
  if (work.removed_role === 'moderator' || !(await isSiteAdministrator(work.user_id)))
    await enqueueRequiredOnCommunityAgentPromptsDeactivated(
      work.banned_by_id ?? work.user_id,
      work.user_id,
      work.community_id,
    )
  await write(sql`/* processCommunityBanReconciliation:consume */
    DELETE FROM community_ban_reconciliations WHERE id = ${work.id}
  `)
  return true
}

/** Read the way the prompt routes read the caller's roles. */
async function isSiteAdministrator(userId: string): Promise<boolean> {
  return isAdminUser(await getPrivateUserByAny(userId, { readOnly: false }))
}

type ReconciliationWork = {
  id: string
  community_id: string
  user_id: string
  banned_by_id: string | null
  removed_role: CommunityMemberRole | null
  owes_prompt_cleanup: boolean
}

async function applyCommunityBanReconciliation(
  selectWork: SQLStatement,
): Promise<ReconciliationWork | undefined> {
  await using query = await beginTransaction()
  const options = { query }
  const {
    rows: [work],
  } = await writeCommunityMembershipMutation<ReconciliationWork>(
    sql`/* processCommunityBanReconciliation */
    WITH work AS (
      SELECT id, community_id, user_id FROM community_ban_reconciliations
      `.append(selectWork).append(sql`
    ), ban AS (
      SELECT work.community_id, work.user_id, active.banned_by_id
      FROM work
      CROSS JOIN LATERAL (
        SELECT banned_by_id FROM community_bans
        WHERE community_id = work.community_id AND user_id = work.user_id
          AND lifted_at IS NULL
          AND COALESCE(expires_at, 'infinity'::timestamptz) > CURRENT_TIMESTAMP
        ORDER BY COALESCE(expires_at, 'infinity'::timestamptz), id
        LIMIT 1
      ) AS active
    ), removed AS (
      UPDATE community_members AS member
      SET removed_at = CURRENT_TIMESTAMP, removed_by_id = ban.banned_by_id
      FROM ban
      WHERE member.community_id = ban.community_id AND member.user_id = ban.user_id
        AND member.removed_at IS NULL AND member.role <> 'owner'
      RETURNING member.role
    ), outcome AS (
      SELECT work.id, work.community_id, work.user_id, ban.banned_by_id,
        (SELECT role FROM removed) AS removed_role,
        EXISTS (SELECT 1 FROM removed WHERE role = 'moderator')
        OR (
          EXISTS (
            SELECT 1 FROM community_agent_prompts prompt
            WHERE prompt.community_id = work.community_id AND prompt.created_by_id = work.user_id
              AND prompt.is_slot_allocated AND prompt.deleted_at IS NULL
          )
          AND NOT EXISTS (
            SELECT 1 FROM community_members privileged
            WHERE privileged.community_id = work.community_id AND privileged.user_id = work.user_id
              AND privileged.removed_at IS NULL AND privileged.role IN ('moderator', 'owner')
          )
        ) AS owes_prompt_cleanup
      FROM work
      LEFT JOIN ban ON TRUE
    ), consumed AS (
      DELETE FROM community_ban_reconciliations AS event
      USING outcome
      WHERE event.id = outcome.id AND NOT outcome.owes_prompt_cleanup
    )
    SELECT id, community_id, user_id, banned_by_id, removed_role, owes_prompt_cleanup FROM outcome
    `),
    ([row]) =>
      row?.removed_role
        ? { userIds: [row.user_id], communityIds: [row.community_id] }
        : { userIds: [], communityIds: [] },
    options,
  )
  if (work?.removed_role === 'moderator')
    await deleteCommunitySlot(work.community_id, work.user_id, options)
  await query.commit()
  return work
}
