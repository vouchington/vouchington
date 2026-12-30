'use client'

import { Button } from '@/components/ui/button'
import { CaseCells } from '@/components/moderation/case-cells'
import { TimeAgo } from '@/components/shared/time-ago'
import type { ReviewDisputeSummary } from '@/types/review-disputes'
import { useTranslations } from '@/lib/i18n/use-translations'
import { DISPUTE_REASON_LABEL_KEYS } from './dispute-reasons'
import { DisputeContext } from './dispute-context'

interface DisputeRowProps {
  dispute: ReviewDisputeSummary
  disabled: boolean
  onOpen: (id: string) => void
}

/** A summary row; drafts, notes and the claim load from the detail read when staff open it. */
export function DisputeRow({ dispute, disabled, onOpen }: DisputeRowProps) {
  const t = useTranslations()
  return (
    <tr data-pw='dispute-row'>
      <td className='whitespace-nowrap px-4 py-3 text-sm tabular-nums'>
        <span className='inline-block w-32 truncate align-bottom'>
          <TimeAgo date={dispute.created_at} />
        </span>
      </td>
      <td className='px-4 py-3 text-sm'>
        <DisputeContext dispute={dispute} />
      </td>
      <td className='px-4 py-3 text-sm'>
        <span className='text-xs'>{t(DISPUTE_REASON_LABEL_KEYS[dispute.reason])}</span>
      </td>
      <CaseCells summary={dispute} />
      <td className='px-4 py-3'>
        <Button
          size='touchSm'
          variant='outline'
          disabled={disabled}
          onClick={() => onOpen(dispute.id)}
          data-pw='dispute-open'
        >
          {t('extracted.disputes.disputesTable.review_aff0766a')}
        </Button>
      </td>
    </tr>
  )
}
