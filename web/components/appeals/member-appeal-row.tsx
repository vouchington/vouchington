'use client'

import { TimeAgo } from '@/components/shared/time-ago'
import type { ModerationAppealSummary } from '@/types/appeals'
import type { MessageKey, Translator } from '@ts-shared/ui-messages'
import { useTranslations } from '@/lib/i18n/use-translations'

interface MemberAppealRowProps {
  appeal: ModerationAppealSummary
}

const APPEAL_STATUS_LABELS: Record<ModerationAppealSummary['status'], MessageKey> = {
  pending: 'extracted.admin.reportsClient.statusPending',
  resolved: 'extracted.disputes.memberDisputeRow.resolved',
  dismissed: 'extracted.admin.reportsClient.statusDismissed',
}

function targetLabel(appeal: ModerationAppealSummary, t: Translator): string {
  if (appeal.community_ban_id) return t('extracted.appeals.appealRow.communityBan_8ec5b51b')
  if (appeal.user_warning_id) return t('extracted.appeals.appealRow.warning_e981ddae')
  if (appeal.user_suspension_id) return t('extracted.appeals.appealRow.platformSuspension_e2501d84')
  if (appeal.post_id && appeal.post_removal_kind === 'community')
    return t('extracted.appeals.appealRow.communityPostRemoval_b5b52d7e')
  if (appeal.post_id && appeal.post_removal_kind === 'platform')
    return t('extracted.appeals.appealRow.platformPostRemoval_a55ee32d')
  if (appeal.post_id) return t('extracted.appeals.appealRow.postRemoval_84e75d95')
  return t('extracted.cardsManager.cardRow.unknown_b764cdc0')
}

export function MemberAppealRow({ appeal }: MemberAppealRowProps) {
  const t = useTranslations()
  return (
    <tr data-pw='member-appeal-row'>
      <td className='whitespace-nowrap px-4 py-3 text-sm tabular-nums'>
        <TimeAgo date={appeal.created_at} />
      </td>
      <td className='px-4 py-3 text-sm'>
        <span className='text-xs'>{targetLabel(appeal, t)}</span>
      </td>
      <td className='px-4 py-3 text-sm'>
        <span className='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-border'>
          {t(APPEAL_STATUS_LABELS[appeal.status])}
        </span>
      </td>
      {appeal.sent_at && appeal.public_response ? (
        <td className='max-w-xs px-4 py-3 text-sm'>
          <p className='text-sm'>{appeal.public_response}</p>
        </td>
      ) : (
        <td className='px-4 py-3 text-xs text-muted-foreground'>
          {t('extracted.appeals.memberAppealRow.pendingReview_f1c45f3f')}
        </td>
      )}
    </tr>
  )
}
