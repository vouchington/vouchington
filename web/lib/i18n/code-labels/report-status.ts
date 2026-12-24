import type { MessageKey } from '@ts-shared/ui-messages'
import type { MemberModerationReport } from '@/lib/api/client/reports'

export const REPORT_STATUS_LABEL_KEYS: Record<MemberModerationReport['status'], MessageKey> = {
  pending: 'extracted.admin.reportsClient.statusPending',
  reviewed: 'extracted.admin.reportsClient.statusReviewed',
  actioned: 'extracted.admin.reportsClient.statusActioned',
  dismissed: 'extracted.admin.reportsClient.statusDismissed',
}
