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
  const { rows: memberships } = await query<{ plan: string }>(sql`
    /* readSlotInventory: entitlement */
    SELECT entitlement.plan
    FROM memberships m
    JOIN view_memberships entitlement ON entitlement.id = m.id
    JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
    WHERE m.user_id = ${userId} AND m.projection_ended_at IS NULL
      AND entitlement.status IN ('active', 'past_due')
    LIMIT 1
  `)
  const limit = classifierSlotLimit(memberships[0]?.plan)
  const { rows } = await query<Allocation>(sql`
    /* readSlotInventory: assignments */
    SELECT s.community_id, s.slot_number, c.slug, c.name,
      cm.id IS NOT NULL AND c.deleted_at IS NULL AND c.archived_at IS NULL AS eligible
    FROM community_classifier_slots s
    JOIN communities c ON c.id = s.community_id
    LEFT JOIN community_members cm ON cm.community_id = s.community_id
      AND cm.user_id = s.user_id AND cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
    WHERE s.user_id = ${userId}
    ORDER BY s.slot_number
    LIMIT ${MAX_CLASSIFIER_SLOTS}
  `)
  // A released position leaves a hole. Count eligible assignments, not the highest position.
  const active = rows.filter(row => row.eligible).slice(0, limit)
  return { limit, active, rows }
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
    eligible_ids: string[]
  }>(sql`
    /* readSlotTarget */
    SELECT target.user_id, target.slot_number, entitlement.plan,
      ARRAY(
        SELECT s.community_id
        FROM community_classifier_slots s
        JOIN communities c ON c.id = s.community_id
        JOIN community_members cm ON cm.community_id = s.community_id AND cm.user_id = s.user_id
        WHERE s.user_id = target.user_id
          AND cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
          AND c.deleted_at IS NULL AND c.archived_at IS NULL
        ORDER BY s.slot_number
        LIMIT ${MAX_CLASSIFIER_SLOTS}
      ) AS eligible_ids
    FROM community_classifier_slots target
    LEFT JOIN users u ON u.id = target.user_id AND u.deleted_at IS NULL
    LEFT JOIN memberships m ON m.user_id = u.id AND m.projection_ended_at IS NULL
    LEFT JOIN view_memberships entitlement ON entitlement.id = m.id
      AND entitlement.status IN ('active', 'past_due')
    WHERE target.community_id = ${communityId}
  `)
  const owner = rows[0]
  const active =
    owner?.eligible_ids.slice(0, classifierSlotLimit(owner.plan)).includes(communityId) ?? false
  return { owner, active }
}
