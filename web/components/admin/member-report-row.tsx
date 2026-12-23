'use client'

import Link from 'next/link'
import type { MessageKey } from '@ts-shared/ui-messages'
import { TimeAgo } from '@/components/shared/time-ago'
import { ReportTargetContent } from '@/components/moderation/report-target-content'
import { useModerationTargetLabel } from '@/components/moderation/use-moderation-target-label'
import { moderationTransparencyCategoryLabel } from '@/components/moderation/moderation-transparency-labels'
import type { MemberModerationReport } from '@/lib/api/client/reports'
import { useTranslations } from '@/lib/i18n/use-translations'

const STATUS_LABEL_KEYS: Partial<Record<string, MessageKey>> = {
  pending: 'extracted.admin.reportsClient.statusPending',
  reviewed: 'extracted.admin.reportsClient.statusReviewed',
  actioned: 'extracted.admin.reportsClient.statusActioned',
  dismissed: 'extracted.admin.reportsClient.statusDismissed',
}

interface MemberReportRowProps {
  report: MemberModerationReport
}

export function MemberReportRow({ report }: MemberReportRowProps) {
  const t = useTranslations()
  const statusLabelKey = STATUS_LABEL_KEYS[report.status]
  const targetLabelFor = useModerationTargetLabel()
  const targetLabel = targetLabelFor(report.target_label)
  return (
    <tr data-pw='member-report-row'>
      <td className='whitespace-nowrap px-6 py-4 text-sm tabular-nums'>
        <TimeAgo date={report.created_at} />
      </td>
      <td className='px-6 py-4 text-sm'>
        <div className='flex flex-col gap-1'>
          <span className='text-xs uppercase text-muted-foreground'>
            {targetLabelFor(report.entity_type)}
          </span>
          {report.target_path ? (
            <Link
              href={report.target_path}
              className='font-medium underline'
              prefetch={false}
            >
              <ReportTargetContent
                fallback={targetLabel}
                targetContent={report.target_content}
              />
            </Link>
          ) : (
            <span>
              <ReportTargetContent
                fallback={targetLabel}
                targetContent={report.target_content}
              />
            </span>
          )}
        </div>
      </td>
      <td
        className='px-6 py-4 text-sm'
        data-pw='report-reason'
      >
        {moderationTransparencyCategoryLabel(report.reason, t)}
      </td>
      <td className='px-6 py-4 text-sm'>
        <span className='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-border'>
          {statusLabelKey ? t(statusLabelKey) : report.status}
        </span>
      </td>
    </tr>
  )
}
