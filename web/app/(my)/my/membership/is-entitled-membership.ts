import type { EffectiveMembership } from '@/types/api-responses'

export function isEntitledMembership(
  membership: EffectiveMembership | null,
): membership is EffectiveMembership {
  return membership !== null && (membership.status === 'active' || membership.status === 'past_due')
}
