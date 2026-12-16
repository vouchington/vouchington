import { beginTransaction, write, type QueryExecutor } from '@data-stores/psql'
import {
  isSerializationFailure,
  retrySerializableTransaction,
} from '@modules/utils/serialization-conflict'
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
  const owned = inventory.rows.some(slot => slot.community_id === communityId)
  return {
    enabled: true,
    active: owned
      ? inventory.active.some(slot => slot.community_id === communityId)
      : await isCommunityClassifierEnabled(communityId),
    owned,
    limit: inventory.limit,
    used: inventory.rows.length,
    slots: inventory.active.map(({ slug, name }) => ({ slug, name })),
  }
}

export async function claimCommunityClassifierSlot(
  userId: string,
  communityId: string,
  fromCommunitySlug?: string,
) {
  if (!moderatorEvalsEnabled()) return 'disabled'
  try {
    return await retrySerializableTransaction(() =>
      claimSlot(userId, communityId, fromCommunitySlug),
    )
  } catch (err) {
    if (isSerializationFailure(err)) return 'occupied'
    throw err
  }
}

async function claimSlot(userId: string, communityId: string, fromCommunitySlug?: string) {
  await using query = await beginTransaction({ serializable: true })
  const eligibleModerator = sql`
    FROM community_members cm JOIN communities c ON c.id = cm.community_id
    WHERE cm.user_id = ${userId} AND cm.community_id = ${communityId}
      AND cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
      AND c.deleted_at IS NULL AND c.archived_at IS NULL
    LIMIT 1
  `
  const { rowCount } = await query(
    sql`/* claimCommunityClassifierSlot: moderator */ SELECT 1 `.append(eligibleModerator),
  )
  if (!rowCount) return 'forbidden'
  const { limit, active, rows } = await readSlotInventory({ query, userId })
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
  if (!source && rows.length >= limit) return target.owner?.user_id === userId ? 'paused' : 'limit'

  // Each purchased position is unique per user. Concurrent claims that choose the
  // same free position cannot both commit, even across two different communities.
  let position = source?.slot_number ?? 1
  if (!source) while (rows.some(slot => slot.slot_number === position)) position++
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
  const inserted = await query(
    sql`
    /* claimCommunityClassifierSlot */
    INSERT INTO community_classifier_slots (community_id, user_id, slot_number)
    SELECT ${communityId}, ${userId}, ${position}
  `
      .append(eligibleModerator)
      .append(sql` ON CONFLICT DO NOTHING`),
  )
  // Disposal rolls back both deletes when either unique key lost a race.
  if (!inserted.rowCount) return 'occupied'
  await query.commit()
  return 'ok'
}

export async function releaseCommunityClassifierSlot(userId: string, communityId: string) {
  if (!moderatorEvalsEnabled()) return 'disabled'
  const { rowCount } = await write(sql`
    /* releaseCommunityClassifierSlot */
    DELETE FROM community_classifier_slots WHERE community_id = ${communityId} AND user_id = ${userId}
  `)
  return rowCount ? 'ok' : 'not_owned'
}
