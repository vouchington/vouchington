import type { MessageKey } from '@ts-shared/ui-messages'
import type { EffectiveMembership } from '@/types/api-responses'

export const MEMBERSHIP_STATUS_LABEL_KEYS: Record<EffectiveMembership['status'], MessageKey> = {
  active: 'shared.membershipStatus.active',
  cancelled: 'shared.membershipStatus.cancelled',
  expired: 'shared.membershipStatus.expired',
  past_due: 'shared.membershipStatus.pastDue',
  paused: 'shared.membershipStatus.paused',
}
