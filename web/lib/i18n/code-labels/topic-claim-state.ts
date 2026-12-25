import type { MessageKey } from '@ts-shared/ui-messages'
import type { getTopicClaimState } from '@/types/topic-claims'

export const TOPIC_CLAIM_STATE_LABEL_KEYS: Record<
  ReturnType<typeof getTopicClaimState>,
  MessageKey
> = {
  pending: 'extracted.admin.reportsClient.statusPending',
  verified: 'extracted.auth.mfaStep.verified_4f783840',
  rejected: 'extracted.communities.applicationReview.rejected_aea4a04a',
  revoked: 'extracted.communities.inviteItem.revoked_f6f738d0',
}
