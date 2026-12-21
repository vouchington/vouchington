import type { TopicMetrics } from '@/types/topics'
import { formatPublicCount } from '@/lib/utils/format-public-count'
import type { NumberFormatLocale } from '@ts-shared/utils/format'

export interface TopicDetailTab {
  name: string
  label: string
  path: string
}

const postCountKeys = ['discussions', 'reviews', 'experiences'] as const

interface PostTabOptions {
  countsAreMinimum?: boolean
  countKey: 'reviews' | 'experiences' | 'posts'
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
  const keys = options.countKey === 'posts' ? postCountKeys : [options.countKey]
  const publicCount = keys.reduce((sum, key) => sum + (metrics?.count?.[key] ?? 0), 0)
  const lowerBound = keys.some(key => metrics?.count_capped?.[key])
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
