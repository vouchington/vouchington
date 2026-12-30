'use client'

import { Button } from '@/components/ui/button'
import { CaseCells } from '@/components/moderation/case-cells'
import { TimeAgo } from '@/components/shared/time-ago'
import type { ModerationAppealSummary } from '@/types/appeals'
import { useTranslations } from '@/lib/i18n/use-translations'
import { AppealContext } from './appeal-context'

interface AppealRowProps {
  appeal: ModerationAppealSummary
  disabled: boolean
  onOpen: (id: string) => void
}

/** A summary row; the reason, drafts and notes load from the detail read when staff open it. */
export function AppealRow({ appeal, disabled, onOpen }: AppealRowProps) {
  const t = useTranslations()
  return (
    <tr
      data-pw='appeal-row'
      data-appeal-id={appeal.id}
    >
      <td className='whitespace-nowrap px-4 py-3 text-sm tabular-nums'>
        <span className='inline-block w-32 truncate align-bottom'>
          <TimeAgo date={appeal.created_at} />
        </span>
        {appeal.is_overdue ? (
          <span className='ml-1 text-xs font-medium text-destructive'>
            {t('extracted.appeals.appealRow.overdue_7038dedb')}
          </span>
        ) : null}
      </td>
      <td className='px-4 py-3 text-sm'>
        <AppealContext appeal={appeal} />
      </td>
      <CaseCells summary={appeal} />
      <td className='px-4 py-3'>
        <Button
          size='touchSm'
          variant='outline'
          disabled={disabled}
          onClick={() => onOpen(appeal.id)}
          data-pw='appeal-open'
        >
          {t('extracted.appeals.appealRow.review_aff0766a')}
        </Button>
      </td>
    </tr>
  )
}
