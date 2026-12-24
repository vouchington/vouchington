import type { MessageKey } from '@ts-shared/ui-messages'
import type { ReportReason } from '@/lib/api/client/reports-contracts'

export const REPORT_REASON_LABEL_KEYS: Record<ReportReason, MessageKey> = {
  spam: 'extracted.shared.reportReasonFieldset.spam_94a9eac4',
  harassment: 'extracted.shared.reportReasonFieldset.harassment_98a7655d',
  misinformation: 'extracted.shared.reportReasonFieldset.misinformation_34d52e35',
  illegal_content: 'extracted.shared.reportReasonFieldset.illegalContent_641a0f48',
  vote_manipulation: 'extracted.shared.reportReasonFieldset.voteManipulation_6612069f',
  proof: 'extracted.shared.reportReasonFieldset.askForProof',
  other: 'extracted.shared.reportReasonFieldset.other_f97e9da0',
}
