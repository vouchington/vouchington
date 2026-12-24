import type { MessageKey } from '@ts-shared/ui-messages'
import type { ModerationAppealSummary } from '@/types/appeals'

/** For appeals and disputes, which go through the same steps. */
export const CASE_STATUS_LABEL_KEYS: Record<ModerationAppealSummary['status'], MessageKey> = {
  pending: 'extracted.admin.reportsClient.statusPending',
  resolved: 'extracted.disputes.memberDisputeRow.resolved',
  dismissed: 'extracted.admin.reportsClient.statusDismissed',
}
