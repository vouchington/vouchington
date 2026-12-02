import { ENTITLED_STATUSES } from '@/components/memberships/plan-card-data'
import type { EffectiveMembership } from '@/types/api-responses'

export function isEntitledMembership(
  membership: EffectiveMembership | null,
): membership is EffectiveMembership {
  return membership !== null && ENTITLED_STATUSES.has(membership.status)
}
