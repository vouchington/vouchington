import { codeLabel } from '@/lib/i18n/code-label'
import { REPORT_REASON_LABEL_KEYS } from '@/lib/i18n/code-labels/report-reason'
import type { Translator } from '@ts-shared/ui-messages'
import { formatNumber } from '@ts-shared/utils/format'
import type { ModerationReportReasonBreakdown } from './reports-client-types'

export function formatReasonBreakdown(
  breakdown: ModerationReportReasonBreakdown,
  uiLocale: string,
  t: Translator,
): string {
  if (breakdown.length === 0) return t('shared.reports.noReasons')
  return breakdown
    .map(
      item =>
        `${codeLabel(REPORT_REASON_LABEL_KEYS, item.reason, t)} ${formatNumber(item.count, uiLocale)}`,
    )
    .join(', ')
}

export function buildReportsPageHref(options: {
  viewerTier?: 'staff' | 'member'
  aboutCommunityModerator?: boolean
  after?: string
  before?: string
  cluster?: 'entity' | 'none'
  sort?: string
  status?: string
}): string {
  const params = new URLSearchParams()
  if (options.status) params.set('status', options.status)
  if (options.sort) params.set('sort', options.sort)
  if (options.cluster) params.set('cluster', options.cluster)
  if (options.aboutCommunityModerator) params.set('about_community_moderator', 'true')
  if (options.after) params.set('after', options.after)
  if (options.before) params.set('before', options.before)
  const query = params.toString()
  const basePath = options.viewerTier === 'member' ? '/my/reports' : '/reports'
  return query ? `${basePath}?${query}` : basePath
}
