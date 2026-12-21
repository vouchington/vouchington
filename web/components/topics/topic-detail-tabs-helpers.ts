import type { TopicMetrics } from '@/types/topics'
import { formatPublicCount } from '@/lib/utils/format-public-count'
import type { NumberFormatLocale } from '@ts-shared/utils/format'

export interface TopicDetailTab {
  name: string
  label: string
  path: string
}

interface PostTabOptions {
  countsAreMinimum?: boolean
  countKey: 'reviews' | 'experiences'
  label: string
  name: string
  path: string
  isActive: boolean
  uiLocale?: NumberFormatLocale
}

export function buildPostTab(
  metrics: Partial<TopicMetrics> | undefined,
  options: PostTabOptions,
): TopicDetailTab | undefined {
  const publicCount = metrics?.count?.[options.countKey] ?? 0
  const lowerBound = metrics?.count_capped?.[options.countKey] === true
  if (publicCount === 0 && !lowerBound && !options.isActive) {
    return
  }

  return {
    name: options.name,
    label:
      publicCount > 0 || lowerBound
        ? formatTabLabel(
            options.label,
            publicCount,
            options.countsAreMinimum || lowerBound,
            options.uiLocale,
          )
        : options.label,
    path: options.path,
  }
}

export function formatTabLabel(
  label: string,
  count: number,
  hasMore: boolean = false,
  uiLocale?: NumberFormatLocale,
) {
  return `${label} (${formatPublicCount(count, hasMore, uiLocale)})`
}

export function hasCappedPostCounts(metrics: Partial<TopicMetrics> | undefined): boolean {
  return (['discussions', 'reviews', 'experiences'] as const).some(
    key => metrics?.count_capped?.[key],
  )
}
