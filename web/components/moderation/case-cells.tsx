'use client'

import { codeLabel } from '@/lib/i18n/code-label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CASE_ACTION_LABEL_KEYS } from '@/lib/i18n/code-labels/case-action'
import { CASE_STATUS_LABEL_KEYS } from '@/lib/i18n/code-labels/case-status'
import type { ModerationAppealSummary } from '@/types/appeals'
import type { ReviewDisputeSummary } from '@/types/review-disputes'

type CaseSummary = ModerationAppealSummary | ReviewDisputeSummary

/** What the AI draft of an appeal or a dispute recommends, or that there is no draft. */
export function CaseAiRecommendation({
  hasDraft,
  action,
}: {
  hasDraft: boolean
  action: CaseSummary['recommended_action']
}) {
  const t = useTranslations()
  if (!hasDraft) {
    return (
      <span className='text-xs text-muted-foreground'>
        {t('extracted.appeals.appealRow.noDraftYet_711e568f')}
      </span>
    )
  }
  return (
    <p className='text-xs font-medium text-muted-foreground'>
      {t('extracted.appeals.appealRow.aiRecommendedaction_a89b7966', {
        recommendedAction: action ? codeLabel(CASE_ACTION_LABEL_KEYS, action, t) : '—',
      })}
    </p>
  )
}

/** The status, AI draft and public response cells that the staff queues of both share. */
export function CaseCells({ summary }: { summary: CaseSummary }) {
  const t = useTranslations()
  return (
    <>
      <td className='px-4 py-3 text-sm'>
        <span className='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-border'>
          {codeLabel(CASE_STATUS_LABEL_KEYS, summary.status, t)}
        </span>
      </td>
      <td className='max-w-xs px-4 py-3 text-sm'>
        <CaseAiRecommendation
          hasDraft={Boolean(summary.has_ai_draft)}
          action={summary.recommended_action}
        />
      </td>
      <td className='max-w-xs px-4 py-3 text-sm'>
        <span className='text-xs'>{summary.public_response ?? '—'}</span>
      </td>
    </>
  )
}
