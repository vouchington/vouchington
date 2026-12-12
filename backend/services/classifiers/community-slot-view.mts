import { getCommunityClassifierSlot } from './community-slots.mts'

export async function getCommunityClassifierSlotView(currentUserId: string, communityId: string) {
  const { enabled, active, owned, limit, slots } = await getCommunityClassifierSlot(
    currentUserId,
    communityId,
  )
  if (!enabled) return null

  const used = slots.length
  const canClaim = !active && used < limit
  const canMove = !active && used > 0 && limit > 0
  let blockedReason: 'already_active' | 'membership_required' | 'limit_reached' | null = null
  if (active && !owned) blockedReason = 'already_active'
  else if (!active && limit === 0) blockedReason = 'membership_required'
  else if (!active && used >= limit) blockedReason = 'limit_reached'

  return {
    active,
    owned,
    limit,
    used,
    can_claim: canClaim,
    can_move: canMove,
    can_release: owned,
    blocked_reason: blockedReason,
    move_sources: canMove ? slots : [],
  }
}
