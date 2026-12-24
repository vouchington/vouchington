import type { MessageKey } from '@ts-shared/ui-messages'
import type { ReviewDisputeReason } from '@ts-shared/utils/moderation-catalogs'

export const DISPUTE_REASON_LABEL_KEYS: Record<ReviewDisputeReason, MessageKey> = {
  factually_inaccurate: 'extracted.disputes.disputeForm.factuallyInaccurate_d5e5ace7',
  defamatory: 'extracted.disputes.disputeForm.defamatory_171d85c2',
  impersonation: 'extracted.disputes.disputeForm.impersonation_05955157',
  privacy_violation: 'extracted.disputes.disputeForm.privacyViolation_a9d167e4',
  other: 'extracted.disputes.disputeForm.other_f97e9da0',
}
