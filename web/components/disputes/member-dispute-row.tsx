'use client'

import { PostContentText } from '@/components/posts/post-content-text'
import { TimeAgo } from '@/components/shared/time-ago'
import type { ReviewDisputeSummary } from '@/types/review-disputes'
import { useTranslations } from '@/lib/i18n/use-translations'
import { DISPUTE_REASON_LABEL_KEYS } from './dispute-reasons'

interface MemberDisputeRowProps {
  dispute: ReviewDisputeSummary
}

export function MemberDisputeRow({ dispute }: MemberDisputeRowProps) {
  const t = useTranslations()
  const status = {
    pending: t('extracted.disputes.memberDisputeRow.pending'),
    resolved: t('extracted.disputes.memberDisputeRow.resolved'),
    dismissed: t('extracted.disputes.memberDisputeRow.dismissed'),
  }[dispute.status]
  const action = dispute.resolution_action
  const outcome =
    action &&
    {
      remove: t('extracted.disputes.memberDisputeRow.removed'),
      annotate: t('extracted.disputes.memberDisputeRow.annotated'),
      no_action: t('extracted.disputes.memberDisputeRow.noAction'),
      dismiss: null,
    }[action]
  const reply = dispute.sent_at && dispute.public_response
  return (
    <tr data-pw='member-dispute-row'>
      <td className='whitespace-nowrap px-4 py-3 text-sm tabular-nums'>
        <span className='inline-block w-32 truncate align-bottom'>
          <TimeAgo date={dispute.created_at} />
        </span>
      </td>
      <td className='px-4 py-3 text-sm'>
        {dispute.post_content ? (
          <PostContentText
            as='span'
            className='font-medium'
            content={dispute.post_content}
          />
        ) : (
          <span>
            {dispute.post_label === 'review'
              ? t('extracted.disputes.disputesTable.review_aff0766a')
              : dispute.post_label}
          </span>
        )}
      </td>
      <td className='px-4 py-3 text-sm'>{t(DISPUTE_REASON_LABEL_KEYS[dispute.reason])}</td>
      <td className='px-4 py-3 text-sm'>
        <span className='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-border'>
          {status}
        </span>
      </td>
      <td className='max-w-xs break-words px-4 py-3 text-sm'>
        {dispute.status !== 'pending' && outcome && <p className='font-medium'>{outcome}</p>}
        {reply ? (
          <p>{reply}</p>
        ) : (
          <p className='text-xs text-muted-foreground'>
            {dispute.status === 'pending'
              ? t('extracted.disputes.memberDisputeRow.pendingReview_f1c45f3f')
              : t('extracted.disputes.memberDisputeRow.noReply')}
          </p>
        )}
      </td>
    </tr>
  )
}
