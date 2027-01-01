import type { QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { classifierSlotLimit, MAX_CLASSIFIER_SLOTS } from './moderator-evals-config.mts'

type Allocation = {
  community_id: string
  slot_number: number
  slug: string
  name: string
  eligible: boolean
}

export async function readSlotInventory({
  query,
  userId,
}: {
  query: QueryExecutor
  userId: string
}) {
  // Use the same effective projection, including family expiry and past-due grace,
  // as getUserActiveMembership. A replacement source keeps the moderator’s allocations.
  // Scalar subqueries guarantee the plan comes back even when there are no assignments.
  const { rows } = await query<{
    plan: string | null
    assignments: Allocation[]
  }>(sql`
    /* readSlotInventory */
    WITH entitlement AS (
      SELECT entitlement.plan
      FROM memberships m
      JOIN view_memberships entitlement ON entitlement.id = m.id
      JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
      WHERE m.user_id = ${userId} AND m.projection_ended_at IS NULL
        AND entitlement.status IN ('active', 'past_due')
      LIMIT 1
    ),
    assignments AS (
      SELECT s.community_id, s.slot_number, c.slug, c.name,
        cm.id IS NOT NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AS eligible
      FROM community_classifier_slots s
      JOIN communities c ON c.id = s.community_id
      LEFT JOIN community_members cm ON cm.community_id = s.community_id
        AND cm.user_id = s.user_id AND cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
      WHERE s.user_id = ${userId}
      ORDER BY s.slot_number
      LIMIT ${MAX_CLASSIFIER_SLOTS}
    )
    SELECT
      (SELECT plan FROM entitlement) AS plan,
      COALESCE(
        (SELECT json_agg(assignments ORDER BY slot_number) FROM assignments),
        '[]'::json
      ) AS assignments
  `)
  const limit = classifierSlotLimit(rows[0]?.plan ?? undefined)
  const assignmentRows = rows[0]?.assignments ?? []
  // A claim that overlaps losing access can leave a row behind. The moderator cannot release it, so
  // it must not spend their capacity. A claim that needs its room deletes it.
  const allocations = assignmentRows.filter(row => row.eligible)
  return {
    limit,
    allocations,
    // A released position leaves a hole. Count eligible assignments, not the highest position.
    active: allocations.slice(0, limit),
    leftovers: assignmentRows.filter(row => !row.eligible),
  }
}

export async function readSlotTarget({
  query,
  communityId,
}: {
  query: QueryExecutor
  communityId: string
}) {
  // Dispatch and takeover need one primary snapshot of the current owner,
  // their live entitlement, and their position among eligible assignments.
  const { rows } = await query<{
    user_id: string
    slot_number: number
    plan: string | null
    eligible_position: number | null
  }>(sql`
    /* readSlotTarget */
    SELECT user_id, slot_number, plan, eligible_position
    FROM view_community_classifier_slots
    WHERE community_id = ${communityId}
  `)
  const owner = rows[0]
  const active =
    owner?.eligible_position != null && owner.eligible_position <= classifierSlotLimit(owner.plan)
  return { owner, active }
}
