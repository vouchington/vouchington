'use client'

import Link from 'next/link'
import { ChevronDown, ExternalLinkIcon } from 'lucide-react'
import { TimeAgo } from '@/components/shared/time-ago'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ReportClusterActions } from './report-cluster-actions'
import { ReportClusterStaffPostActions } from './report-cluster-staff-post-actions'
import { ReportDetail } from './report-cluster-detail'
import { useReportCountLabel } from './report-cluster-count-label'
import { IndicatorBadges } from './report-cluster-indicators'
import { formatReasonBreakdown } from './reports-clustered-format'
import {
  ReportTargetContent,
  ReportTargetPreview,
} from '@/components/moderation/report-target-content'
import { useModerationTargetLabel } from '@/components/moderation/use-moderation-target-label'
import { selectOrdinaryPendingReports } from './reports-clustered-actions'
import type { ReportClusterCardProps } from './report-cluster-card-types'

export function ReportClusterCard({
  active,
  cluster,
  canRemove,
  disabled,
  loadingAction,
  onActiveChange,
  onDismiss,
  onRemoveTarget,
  onReview,
  onRerun,
  onWarn,
  onBanEvasionAction,
  rerunningReportId,
  pendingRerunEntities,
  uiLocale,
}: ReportClusterCardProps) {
  const t = useTranslations()
  const targetLabelFor = useModerationTargetLabel()
  const targetLabel = targetLabelFor(cluster.target_label)
  const reportCountLabel = useReportCountLabel(cluster, uiLocale)
  const summaryLabel = cluster.summary_capped
    ? t('extracted.admin.reportClusterCard.summaryPartial', { count: cluster.report_count })
    : null
  const hasPendingReports = selectOrdinaryPendingReports(cluster).length > 0
  const isPartialReportSet = cluster.reports.length < cluster.report_count
  const canRemoveTarget =
    canRemove && (cluster.entity_type === 'post' || cluster.entity_type === 'comment')
  const entityRerunPending =
    pendingRerunEntities?.has(`${cluster.entity_type}:${cluster.entity_id}`) ?? false
  const adminHref = cluster.admin_action_path ?? cluster.target_path
  // The admin action page is administrator-only; a moderator who followed it would land on a 404,
  // so moderators get the public target page instead.
  const showAdminLink = canRemove && adminHref !== null
  const targetHref =
    !canRemove || (cluster.admin_action_path !== null && cluster.target_path !== adminHref)
      ? cluster.target_path
      : null

  return (
    <Collapsible defaultOpen={cluster.report_count > 1}>
      <div
        data-pw='report-cluster-row'
        data-active={active}
        className={cn(
          'rounded-md border bg-card outline-none transition-colors',
          active && 'ring-2 ring-inset ring-ring',
        )}
      >
        <div className='flex flex-wrap items-start justify-between gap-3 p-4'>
          <CollapsibleTrigger asChild>
            <Button
              data-pw='report-cluster-card-toggle'
              type='button'
              variant='ghost'
              data-moderation-queue-key={cluster.id}
              className='h-auto min-h-11 min-w-0 flex-[1_1_12rem] items-start justify-start gap-3 whitespace-normal p-0 text-left hover:bg-transparent'
              onFocus={() => onActiveChange(cluster.id)}
            >
              <ChevronDown className='mt-1 size-4 shrink-0 text-muted-foreground' />
              <span className='min-w-0 space-y-2'>
                <span className='flex flex-wrap items-center gap-2'>
                  <Badge
                    variant='outline'
                    asChild
                  >
                    <span>{targetLabelFor(cluster.entity_type)}</span>
                  </Badge>
                  {cluster.about_community_moderator ? (
                    <Badge
                      variant='secondary'
                      data-pw='report-cluster-about-community-moderator'
                    >
                      {t('extracted.admin.reportClusterCard.aboutCommunityModerator')}
                    </Badge>
                  ) : null}
                  <span className='min-w-0 font-medium [overflow-wrap:anywhere]'>
                    <ReportTargetContent
                      fallback={targetLabel}
                      targetContent={cluster.target_content}
                    />
                  </span>
                </span>
                <span className='flex flex-wrap items-center gap-2 text-sm text-muted-foreground'>
                  <span>{reportCountLabel}</span>
                  <span>
                    {t('shared.countLabel.format', {
                      count: cluster.reporter_count,
                      unit: 'reporter',
                    })}
                  </span>
                  <span>
                    {t('extracted.admin.reportClusterCard.lastReport_d676b8c1')}{' '}
                    <span className='inline-block w-32 max-w-full truncate align-bottom'>
                      <TimeAgo date={cluster.last_reported_at} />
                    </span>
                  </span>
                </span>
                <span className='flex flex-wrap items-center gap-2'>
                  <span className='text-sm text-muted-foreground'>
                    {formatReasonBreakdown(cluster.reason_breakdown, uiLocale, t)}
                  </span>
                  <IndicatorBadges cluster={cluster} />
                </span>
                {summaryLabel ? (
                  <span className='block text-xs text-muted-foreground'>{summaryLabel}</span>
                ) : null}
              </span>
            </Button>
          </CollapsibleTrigger>
          {showAdminLink ? (
            <Link
              data-pw='report-cluster-open-admin'
              href={adminHref}
              className='inline-flex min-h-11 items-center gap-1 text-xs underline'
              prefetch={false}
            >
              {t('extracted.admin.reportClusterCard.openAdmin_d2e9fce8')}
              <ExternalLinkIcon className='size-3' />
            </Link>
          ) : null}
          {targetHref ? (
            <Link
              data-pw='report-cluster-open-target'
              href={targetHref}
              className='inline-flex min-h-11 items-center gap-1 text-xs underline'
              prefetch={false}
            >
              {t('extracted.admin.reportClusterCard.openTarget_d2e00ca0')}
              <ExternalLinkIcon className='size-3' />
            </Link>
          ) : null}
          <ReportClusterActions
            disabled={disabled || entityRerunPending}
            loadingAction={loadingAction}
            canRemoveTarget={canRemoveTarget}
            hasPendingReports={hasPendingReports}
            isPartialReportSet={isPartialReportSet}
            onDismiss={onDismiss}
            onRemoveTarget={onRemoveTarget}
            onReview={onReview}
          />
          <ReportClusterStaffPostActions
            disabled={disabled || entityRerunPending}
            cluster={cluster}
          />
        </div>
        <ReportTargetPreview
          className='px-4 pb-3'
          targetContent={cluster.target_content}
          href={cluster.target_path}
        />
        <CollapsibleContent>
          <div className='border-t px-4 py-3'>
            <div className='grid gap-3'>
              {cluster.reports.map(report => (
                <ReportDetail
                  key={report.id}
                  report={report}
                  reportCountCapped={report.report_count_capped}
                  uiLocale={uiLocale}
                  disabled={disabled || entityRerunPending}
                  rerunning={rerunningReportId === report.id}
                  onRerun={() => onRerun(report)}
                  onWarn={() => onWarn(report)}
                  onBanEvasionAction={onBanEvasionAction}
                />
              ))}
            </div>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}
