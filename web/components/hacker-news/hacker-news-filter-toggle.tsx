'use client'

import { recordFilter } from '@/lib/api/client/reader-interaction'
import { useRouter, useSearchParams } from 'next/navigation'
import { FilterCheckbox } from '@/components/shared/filter-checkbox'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useHackerNewsConfig } from './hacker-news-config-context'
import { HACKER_NEWS_FILTER_PARAM } from './hacker-news-filter-param'

/** List filter for "seen or mentioned on Hacker News"; the page maps it to the API filter. */
export function HackerNewsFilterToggle({
  searchKind,
  boundPostTimeRange = false,
}: {
  searchKind: 'news' | 'videos' | 'podcast-episodes' | 'posts'
  boundPostTimeRange?: boolean
}) {
  const t = useTranslations()
  const config = useHackerNewsConfig()
  const { push } = useRouter()
  const searchParams = useSearchParams()
  const checked = searchParams.get(HACKER_NEWS_FILTER_PARAM) === '1'
  if (!config.references_visible) return null
  return (
    <FilterCheckbox
      label={t('shared.hackerNews.filterLabel')}
      checked={checked}
      onCheckedChange={next => {
        const params = new URLSearchParams(searchParams.toString())
        if (next) {
          params.set(HACKER_NEWS_FILTER_PARAM, '1')
          if (boundPostTimeRange) params.set('time_range', config.post_time_range_cap)
        } else params.delete(HACKER_NEWS_FILTER_PARAM)
        params.delete('after')
        if (next !== checked) recordFilter(searchKind, HACKER_NEWS_FILTER_PARAM, next ? '1' : '0')
        push(`?${params.toString()}`, { scroll: false })
      }}
      data-pw='hacker-news-filter'
    />
  )
}
