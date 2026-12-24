import type { MessageKey } from '@ts-shared/ui-messages'
import type { Example, HistoryItem } from '@/types/evals'

export const EVAL_RUN_STATUS_LABEL_KEYS: Record<HistoryItem['status'], MessageKey> = {
  completed: 'evals.runCompleted',
  failed: 'copyright.staff.screeningState.failed',
  cancelled: 'evals.runCancelled',
}

export const EVAL_VERDICT_LABEL_KEYS: Record<HistoryItem['verdict'], MessageKey> = {
  met: 'evals.verdictMet',
  missed: 'evals.verdictMissed',
  undecided: 'evals.verdictUndecided',
}

export const EVAL_PRIORITY_LABEL_KEYS: Record<Example['priority'], MessageKey> = {
  critical: 'evals.priorityCritical',
  high: 'evals.priorityHigh',
  medium: 'evals.priorityMedium',
  low: 'evals.priorityLow',
}
