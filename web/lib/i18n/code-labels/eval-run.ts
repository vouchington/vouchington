import type { MessageKey } from '@ts-shared/ui-messages'
import type { EvalScoredPriority, HistoryItem } from '@/types/evals'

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

export const EVAL_PRIORITY_LABEL_KEYS: Record<EvalScoredPriority, MessageKey> = {
  required: 'evals.priorityRequired',
  critical: 'evals.priorityCritical',
  high: 'evals.priorityHigh',
  medium: 'evals.priorityMedium',
  low: 'evals.priorityLow',
}

/** Eval API error codes whose message the app words itself. */
export const EVAL_ERROR_MESSAGE_KEYS = new Map<unknown, MessageKey>([
  ['EVAL_QUOTA_EXHAUSTED', 'evals.quota'],
  ['EVAL_SLOT_REQUIRED', 'evals.slot'],
  ['EVAL_CASES_RULE_ACTION_CHANGED', 'evals.casesRuleActionChanged'],
  ['EVAL_CASE_RULE_ACTION_CHANGED', 'evals.notRunningRuleActionChanged'],
])
