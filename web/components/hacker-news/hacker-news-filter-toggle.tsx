'use client'

import { FilterCheckbox } from '@/components/shared/filter-checkbox'
import { useFilterForm } from '@/components/shared/filter-form-context'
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
  const { params, update } = useFilterForm()
  const checked = params.get(HACKER_NEWS_FILTER_PARAM) === '1'
  if (!config.references_visible) return null
  return (
    <FilterCheckbox
      label={t('shared.hackerNews.filterLabel')}
      checked={checked}
      onCheckedChange={next =>
        update(
          {
            [HACKER_NEWS_FILTER_PARAM]: next ? '1' : undefined,
            ...(next && boundPostTimeRange ? { time_range: config.post_time_range_cap } : {}),
          },
          next === checked ? undefined : [searchKind, HACKER_NEWS_FILTER_PARAM, next ? '1' : '0'],
        )
      }
      data-pw='hacker-news-filter'
    />
  )
}
