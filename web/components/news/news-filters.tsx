'use client'

import type { ReactNode } from 'react'
import { ListFilters } from '@/components/shared/list-filters'
import { HackerNewsFilterToggle } from '@/components/hacker-news/hacker-news-filter-toggle'
import { useTranslations } from '@/lib/i18n/use-translations'
import { UnreadFilter } from '@/components/shared/unread-filter'

export function NewsFilters({
  searchKind,
  showHackerNewsFilter = false,
  children,
}: {
  searchKind: 'news' | 'videos' | 'podcast-episodes'
  showHackerNewsFilter?: boolean
  /** Dropdowns, shown before the on/off filters. */
  children?: ReactNode
}) {
  const t = useTranslations()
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
      childrenBelow
    >
      <div className='flex flex-wrap items-center gap-2'>
        {children}
        <UnreadFilter />
        {showHackerNewsFilter ? <HackerNewsFilterToggle searchKind={searchKind} /> : null}
      </div>
    </ListFilters>
  )
}
