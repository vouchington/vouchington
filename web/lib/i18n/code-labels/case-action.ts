import type { MessageKey } from '@ts-shared/ui-messages'
import type { ModerationAppealAction } from '@/types/appeals'
import type { ReviewDisputeSummary } from '@/types/review-disputes'

/** What staff or the AI draft decide in an appeal or a dispute. */
export const CASE_ACTION_LABEL_KEYS: Record<
  ModerationAppealAction | NonNullable<ReviewDisputeSummary['recommended_action']>,
  MessageKey
> = {
  accept: 'extracted.appeals.appealRow.accept_89713b9c',
  reduce: 'extracted.appeals.appealRow.reduce_42412678',
  deny: 'extracted.appeals.appealRow.deny_05a2d733',
  no_action: 'extracted.disputes.memberDisputeRow.noAction',
  remove: 'extracted.disputes.disputeRow.remove_c3812fc4',
  annotate: 'extracted.disputes.disputeRow.annotate_205fc388',
  dismiss: 'extracted.disputes.disputeRow.dismiss_48845bff',
}
