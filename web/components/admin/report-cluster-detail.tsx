'use client'

import { ReportedNoteQuote } from '@/components/moderation/reported-note-quote'
import { codeLabel } from '@/lib/i18n/code-label'
import Link from 'next/link'
import { useMemo } from 'react'
import { RefreshCw } from 'lucide-react'
import { TimeAgo } from '@/components/shared/time-ago'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { UserModNotesControl } from '@/components/moderation/user-mod-notes-cell'
import { ReportJudgementCounts } from '@/components/moderation/report-judgement-counts'
import { createUserPathname } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'
import { REPORT_REASON_LABEL_KEYS } from '@/lib/i18n/code-labels/report-reason'
import { getUserLabel } from '@/lib/users/user-helpers'
import { ReportRowWarnButton } from './report-row-warn-button'
import { judgementLabel, judgementVariant } from './report-judgement-format'
import type { AdminModerationReport } from './reports-client-types'
import { isOrdinaryPendingReport, isWarnableReportTarget } from './report-action-eligibility'
import { ReportProofRequest } from './report-proof-request'
import { ReportBanEvasionActions } from './report-ban-evasion-actions'

export function ReportDetail({
  report,
  disabled,
  rerunning,
  onRerun,
  onWarn,
  onBanEvasionAction,
  reportCountCapped = false,
  uiLocale = 'en',
}: {
  report: AdminModerationReport
  disabled: boolean
  rerunning: boolean
  onRerun: () => void
  onWarn: () => void
  onBanEvasionAction?: (reportId: string) => void
  reportCountCapped?: boolean
  uiLocale?: string
}) {
  const t = useTranslations()
  const compactNumberFormat = useMemo(
    () =>
      new Intl.NumberFormat(uiLocale, {
        notation: 'compact',
        maximumFractionDigits: 1,
        roundingMode: 'floor',
      }),
    [uiLocale],
  )
  const exactNumberFormat = useMemo(() => new Intl.NumberFormat(uiLocale), [uiLocale])
  const reporterLabel = getUserLabel(
    {
      id: report.reporter_user_id,
      username: report.reporter_username,
      display_account: { name: report.reporter_display_name },
      is_deleted: report.reporter_is_deleted ?? undefined,
    },
    t,
  )
  return (
    <div className='grid gap-2 rounded-md border bg-background p-3 text-sm md:grid-cols-[1fr_auto]'>
      <div className='space-y-1'>
        <div className='flex flex-wrap items-center gap-2'>
          <Badge variant='outline'>{codeLabel(REPORT_REASON_LABEL_KEYS, report.reason, t)}</Badge>
          {report.report_count > 1 || reportCountCapped ? (
            <span className='text-xs text-muted-foreground'>
              {reportCountCapped
                ? t('shared.countLabel.format', {
                    count: report.report_count,
                    unit: 'report',
                  }).replace(
                    exactNumberFormat.format(report.report_count),
                    `${compactNumberFormat.format(report.report_count)}+`,
                  )
                : t('shared.countLabel.format', { count: report.report_count, unit: 'report' })}
            </span>
          ) : null}
          <span className='w-32 max-w-[40%] shrink-0 truncate text-muted-foreground'>
            <TimeAgo date={report.created_at} />
          </span>
          {report.reporter_username ? (
            <Link
              href={createUserPathname(report.reporter_username)}
              className='underline'
              prefetch={false}
            >
              {reporterLabel}
            </Link>
          ) : report.reporter_user_id ? (
            <span className='text-xs'>{reporterLabel}</span>
          ) : null}
        </div>
        {report.reason === 'proof' && report.status === 'pending' && (
          <ReportProofRequest
            reportId={report.id}
            requestedUntil={
              (report as AdminModerationReport & { proof_deadline_at?: string | null })
                .proof_deadline_at
            }
            disabled={disabled}
          />
        )}
        {report.reported_note ? <ReportedNoteQuote note={report.reported_note} /> : null}
        {report.note ? <p className='whitespace-pre-wrap break-words'>{report.note}</p> : null}
        {report.judgement ? (
          <div className='space-y-1'>
            <div className='flex flex-wrap items-center gap-2'>
              <Badge variant={judgementVariant(report.judgement.recommended_action)}>
                {judgementLabel(report.judgement.recommended_action, t)}
              </Badge>
              {report.judgement.is_stale ? (
                <Badge variant='outline'>
                  {t('extracted.admin.reportClusterDetail.outdated_c759f42e')}
                </Badge>
              ) : null}
              <span
                data-pw='report-judgement-internal-response'
                className='text-xs text-muted-foreground'
              >
                {report.judgement.internal_response}
              </span>
            </div>
            <ReportJudgementCounts
              judgedReportCount={report.judgement.judged_report_count}
              judgedReportCountCapped={report.judgement.judged_report_count_capped}
              currentReportCount={report.judgement.current_report_count}
              currentReportCountCapped={report.judgement.current_report_count_capped}
              uiLocale={uiLocale}
            />
            <p
              data-pw='report-judgement-public-response'
              className='text-xs text-muted-foreground'
            >
              {report.judgement.public_response}
            </p>
          </div>
        ) : null}
      </div>
      <div className='flex flex-wrap items-center justify-end gap-2'>
        <UserModNotesControl
          targetUserId={report.entity_type === 'user' ? report.entity_id : null}
        />
        {isOrdinaryPendingReport(report) && isWarnableReportTarget(report) ? (
          <ReportRowWarnButton
            reportId={report.id}
            disabled={disabled}
            onIssued={onWarn}
          />
        ) : null}
        <ReportBanEvasionActions
          disabled={disabled}
          onAction={onBanEvasionAction}
          report={report}
        />
        <Button
          data-pw='report-cluster-detail-re-run-judgement'
          size='touchSm'
          variant='outline'
          disabled={disabled}
          onClick={onRerun}
        >
          {rerunning ? (
            <RefreshCw className='size-4 animate-spin' />
          ) : (
            <RefreshCw className='size-4' />
          )}
          {t('extracted.admin.reportClusterDetail.reRunJudgement_8b575390')}
        </Button>
      </div>
    </div>
  )
}
