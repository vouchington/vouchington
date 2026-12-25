import type { MessageKey } from '@ts-shared/ui-messages'
import type { HistoryItem } from '@/types/evals'

export const EVAL_RUN_STATUS_LABEL_KEYS: Record<HistoryItem['status'], MessageKey> = {
  completed: 'shared.experienceTemplate.completed',
  failed: 'copyright.staff.screeningState.failed',
  cancelled: 'evals.runCancelled',
}

export const EVAL_VERDICT_LABEL_KEYS: Record<HistoryItem['verdict'], MessageKey> = {
  met: 'evals.verdictMet',
  missed: 'evals.verdictMissed',
  undecided: 'evals.verdictUndecided',
}
