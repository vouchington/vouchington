'use client'

import { useHackerNewsConfig } from '@/components/hacker-news/hacker-news-config-context'
import { HACKER_NEWS_FILTER_PARAM } from '@/components/hacker-news/hacker-news-filter-param'
import type { ListFilter } from '@/components/shared/filter-controls'
import { ListFilters } from '@/components/shared/list-filters'
import type { ListFilterPaths } from '@/components/shared/list-filters-path-select'
import { useOptionalAuth } from '@/lib/auth/context'
import { HackerNewsFilterToggle } from '@/components/hacker-news/hacker-news-filter-toggle'
import { useTranslations } from '@/lib/i18n/use-translations'
import { UnreadFilter } from '@/components/shared/unread-filter'

export function NewsFilters({
  searchKind,
  showHackerNewsFilter = false,
  paths,
}: {
  searchKind: 'news' | 'videos' | 'podcast-episodes'
  showHackerNewsFilter?: boolean
  paths?: ListFilterPaths
}) {
  const t = useTranslations()
  const isAuthenticated = useOptionalAuth()?.isAuthenticated
  const { references_visible: referencesVisible } = useHackerNewsConfig()
  const filters: ListFilter[] = []
  if (isAuthenticated) filters.push({ param: 'unread', control: <UnreadFilter /> })
  if (showHackerNewsFilter && referencesVisible) {
    filters.push({
      param: HACKER_NEWS_FILTER_PARAM,
      control: <HackerNewsFilterToggle searchKind={searchKind} />,
    })
  }
  const newsSortOptions = [{ label: t('extracted.news.newsFilters.new_18fdd549'), value: 'new' }]
  return (
    <ListFilters
      searchKind={searchKind}
      placeholder={t('extracted.news.newsFilters.searchByTextOrTopic_a76eda0f')}
      searchLabel={t('extracted.news.newsFilters.searchNews_7477c17c')}
      defaultSort='new'
      sortOptions={newsSortOptions}
      showSort={false}
      enableHashtagSearch
      filters={filters}
      paths={paths}
    />
  )
}
