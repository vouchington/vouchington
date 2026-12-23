import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import type { ModerationJudgementAction } from './reports-client-types'

const JUDGEMENT_LABEL_KEYS: Record<ModerationJudgementAction, MessageKey> = {
  escalate: 'extracted.communities.modQueueReports.escalate_d563aaf7',
  no_action: 'extracted.disputes.memberDisputeRow.noAction',
  remove: 'extracted.communities.modQueueReports.remove_c3812fc4',
  warn: 'extracted.communities.modQueueWarnButton.warn_8448814d',
}

export function judgementVariant(
  action: ModerationJudgementAction,
): 'destructive' | 'review' | 'secondary' {
  if (action === 'remove' || action === 'escalate') return 'destructive'
  if (action === 'warn') return 'review'
  return 'secondary'
}

export function judgementLabel(action: ModerationJudgementAction, t: Translator): string {
  return t(JUDGEMENT_LABEL_KEYS[action])
}
