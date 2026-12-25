import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import sql from 'sql-template-strings'
import { readSlotInventory, readSlotTarget } from '@services/evals/community-slot-inventory'
import { moderatorEvalsEnabled } from '@services/evals/moderator-evals-config'

export async function isCommunityClassifierEnabled(
  communityId: string,
  query: QueryExecutor = write,
): Promise<boolean> {
  return !moderatorEvalsEnabled() || (await readSlotTarget({ query, communityId })).active
}

export async function getCommunityClassifierSlot(userId: string, communityId: string) {
  if (!moderatorEvalsEnabled())
    return { enabled: false, active: false, owned: false, limit: 0, used: 0, slots: [] }
  const inventory = await readSlotInventory({ query: write, userId })
  const owned = inventory.allocations.some(slot => slot.community_id === communityId)
  return {
    enabled: true,
    active: owned
      ? inventory.active.some(slot => slot.community_id === communityId)
      : await isCommunityClassifierEnabled(communityId),
    owned,
    limit: inventory.limit,
    used: inventory.allocations.length,
    slots: inventory.active.map(({ slug, name }) => ({ slug, name })),
  }
}

/**
 * Runs at READ COMMITTED, so unrelated changes cannot abort it. The unique keys on the community and
 * on the moderator's position decide concurrent claims, and the insert checks the moderator again.
 * Access lost while the insert runs can leave a row behind. Dispatch and capacity both ignore it, and
 * a later claim deletes it when keeping it would exceed the moderator's limit.
 */
export async function claimCommunityClassifierSlot(
  userId: string,
  communityId: string,
  fromCommunitySlug?: string,
) {
  if (!moderatorEvalsEnabled()) return 'disabled'
  const eligibleModerator = sql`
    FROM community_members cm JOIN communities c ON c.id = cm.community_id
    WHERE cm.user_id = ${userId} AND cm.community_id = ${communityId}
      AND cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
      AND c.deleted_at IS NULL AND c.archived_at IS NULL
    LIMIT 1
  `
  await using query = await beginTransaction()
  const moderator = await query(
    sql`/* claimCommunityClassifierSlot: moderator */ SELECT 1 `.append(eligibleModerator),
  )
  if (!moderator.rowCount) return 'forbidden'
  const position = await preparePosition({ query, userId, communityId, fromCommunitySlug })
  if (typeof position !== 'number') return position

  const inserted = await query(
    sql`
    /* claimCommunityClassifierSlot */
    INSERT INTO community_classifier_slots (community_id, user_id, slot_number)
    SELECT ${communityId}, ${userId}, ${position}
  `
      .append(eligibleModerator)
      .append(sql` ON CONFLICT DO NOTHING`),
  )
  // Disposal rolls back every delete when either unique key lost a race.
  if (!inserted.rowCount) return 'occupied'
  await query.commit()
  return 'ok'
}

function firstFreePosition(held: { slot_number: number }[]) {
  const positions = held.map(slot => slot.slot_number)
  let position = 1
  while (positions.includes(position)) position++
  return position
}

/** Frees the position a move or takeover replaces, and returns the one to insert at. */
async function preparePosition({
  query,
  userId,
  communityId,
  fromCommunitySlug,
}: {
  query: QueryExecutor
  userId: string
  communityId: string
  fromCommunitySlug: string | undefined
}) {
  const { limit, active, allocations, leftovers } = await readSlotInventory({ query, userId })
  if (!limit) return 'forbidden'
  const target = await readSlotTarget({ query, communityId })
  const source = active.find(slot => slot.slug === fromCommunitySlug)
  if (target.active) {
    // A completed move has already released its source. Keep a different live source intact.
    if (target.owner.user_id !== userId || source) return 'occupied'
    return 'ok'
  }
  if (fromCommunitySlug !== undefined && !source) return 'not_owned'
  // Paused allocations still belong to the moderator until explicitly released.
  if (!source && allocations.length >= limit)
    return target.owner?.user_id === userId ? 'paused' : 'limit'

  // Beyond the limit, a leftover that regains access would displace the slot claimed here.
  const added = source ? 0 : 1
  const dropLeftovers =
    leftovers.length > 0 && allocations.length + leftovers.length + added > limit
  const held = dropLeftovers ? allocations : [...allocations, ...leftovers]
  const position = source?.slot_number ?? firstFreePosition(held)
  if (dropLeftovers) {
    await query(sql`
      /* claimCommunityClassifierSlot: delete leftovers */
      DELETE FROM community_classifier_slots
      WHERE user_id = ${userId} AND community_id = ANY(${leftovers.map(slot => slot.community_id)}::uuid[])
    `)
  }
  if (source) {
    const deleted = await query(sql`
      /* claimCommunityClassifierSlot: move */
      DELETE FROM community_classifier_slots
      WHERE community_id = ${source.community_id} AND user_id = ${userId}
        AND slot_number = ${position}
    `)
    if (!deleted.rowCount) return 'not_owned'
  }
  if (target.owner) {
    await query(sql`
      /* claimCommunityClassifierSlot: replace a lapsed allocation */
      DELETE FROM community_classifier_slots
      WHERE community_id = ${communityId} AND user_id = ${target.owner.user_id}
        AND slot_number = ${target.owner.slot_number}
    `)
  }
  return position
}

export async function releaseCommunityClassifierSlot(userId: string, communityId: string) {
  if (!moderatorEvalsEnabled()) return 'disabled'
  const { rowCount } = await write(sql`
    /* releaseCommunityClassifierSlot */
    DELETE FROM community_classifier_slots WHERE community_id = ${communityId} AND user_id = ${userId}
  `)
  return rowCount ? 'ok' : 'not_owned'
}
