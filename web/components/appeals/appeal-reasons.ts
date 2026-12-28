import type { Translator } from '@ts-shared/ui-messages'
export type ValidationError = { field: 'reason' | 'statement'; message: string }
export function validateAppeal(
  reason: AppealReason | '',
  statement: string,
  t: Translator,
): ValidationError | null {
  if (!reason)
    return {
      field: 'reason',
      message: t('extracted.appeals.appealForm.pleaseSelectAReason_c1776fc7'),
    }
  if (!statement)
    return {
      field: 'statement',
      message: t('extracted.appeals.appealForm.pleaseProvideAStatement_224dea3d'),
    }
  if (statement.length > 3800)
    return {
      field: 'statement',
      message: t('extracted.appeals.appealForm.statementMustBe3800Characters_a7d6b03f'),
    }
  return null
}

export const APPEAL_REASONS = [
  {
    value: 'incorrect_facts',
    label: 'The facts cited are incorrect',
    messageKey: 'extracted.appeals.appealForm.theFactsCitedAreIncorrect_347260e4',
  },
  {
    value: 'wrong_rule',
    label: 'The rule applied does not cover my content',
    messageKey: 'extracted.appeals.appealForm.theRuleAppliedDoesNotCover_d46f8694',
  },
  {
    value: 'context_missing',
    label: 'Important context was not considered',
    messageKey: 'extracted.appeals.appealForm.importantContextWasNotConsidered_238ad55a',
  },
  {
    value: 'disproportionate',
    label: 'The penalty is disproportionate',
    messageKey: 'extracted.appeals.appealForm.thePenaltyIsDisproportionate_3df198f8',
  },
  { value: 'other', label: 'Other', messageKey: 'extracted.appeals.appealForm.other_f97e9da0' },
] as const

export type AppealReason = (typeof APPEAL_REASONS)[number]['value']
