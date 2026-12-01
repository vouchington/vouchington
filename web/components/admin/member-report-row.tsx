'use client'

import Link from 'next/link'
import { TimeAgo } from '@/components/shared/time-ago'
import { ReportTargetContent } from '@/components/moderation/report-target-content'
import { useModerationTargetLabel } from '@/components/moderation/use-moderation-target-label'
import type { MemberModerationReport } from '@/lib/api/client/reports'

interface MemberReportRowProps {
  report: MemberModerationReport
}

export function MemberReportRow({ report }: MemberReportRowProps) {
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
        {report.reason}
      </td>
      <td className='px-6 py-4 text-sm'>
        <span
          data-pw='member-report-status'
          className='inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-border'
        >
          {report.status}
        </span>
      </td>
    </tr>
  )
}
