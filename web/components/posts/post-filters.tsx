'use client'

import { useHackerNewsConfig } from '@/components/hacker-news/hacker-news-config-context'

/**
 * Post filters component
 * Horizontal scrollable filter chips for mobile-friendly filtering
 */

import { HACKER_NEWS_FILTER_PARAM } from '@/components/hacker-news/hacker-news-filter-param'
import { hackerNewsPostTimeRange, POST_TIME_RANGES } from '@/lib/posts/time-range'
import { useFilterForm } from '@/components/shared/filter-form-context'
import type { ListFilter } from '@/components/shared/filter-controls'
import { ListFilters } from '@/components/shared/list-filters'
import { HackerNewsFilterToggle } from '@/components/hacker-news/hacker-news-filter-toggle'
import { useTranslations } from '@/lib/i18n/use-translations'
import { PostTimeRangeSelect } from './post-time-range-select'

interface PostFiltersProps {
  showSearch?: boolean
  showSort?: boolean
  sortOptions?: Array<{ label: string; value: string; description: string }>
  defaultSort?: string
  enableHashtagSearch?: boolean
  enableRelevanceSort?: boolean
  /** Adds the time range dropdown; lists that do not search by time leave it off. */
  showTimeRange?: boolean
  showHackerNewsFilter?: boolean
}

export function PostFilters({
  showSearch = true,
  showSort = true,
  sortOptions,
  defaultSort = 'new',
  enableHashtagSearch = true,
  enableRelevanceSort = true,
  showTimeRange = false,
  showHackerNewsFilter = false,
}: PostFiltersProps) {
  const t = useTranslations()
  const hnConfig = useHackerNewsConfig()
  const filters: ListFilter[] = []
  if (showTimeRange) {
    filters.push({
      param: 'time_range',
      label: t('extracted.posts.postTimeRangeSelect.label'),
      control: <PostTimeRangeFilter showHackerNewsFilter={showHackerNewsFilter} />,
    })
  }
  if (showHackerNewsFilter && hnConfig.references_visible) {
    filters.push({
      param: HACKER_NEWS_FILTER_PARAM,
      control: (
        <HackerNewsFilterToggle
          searchKind='posts'
          boundPostTimeRange={showTimeRange}
        />
      ),
    })
  }
  const resolvedSortOptions = sortOptions ?? [
    {
      label: t('extracted.posts.postFilters.hot_0ec53894'),
      value: 'hot',
      description: t('extracted.posts.postFilters.sortByTrendingScore_f85080e3'),
    },
    {
      label: t('extracted.posts.postFilters.new_18fdd549'),
      value: 'new',
      description: t('extracted.posts.postFilters.sortByMostRecent_20464d27'),
    },
  ]
  const searchOnlySortOptions = enableRelevanceSort
    ? [
        {
          label: t('extracted.posts.postFilters.relevance_e2736174'),
          value: 'relevance',
          description: t('extracted.posts.postFilters.sortBySearchRelevance_ab2fd9fe'),
        },
      ]
    : undefined
  return (
    <ListFilters
      searchKind='posts'
      placeholder={t('extracted.posts.postFilters.searchByTextOrTopic_a76eda0f')}
      defaultSort={defaultSort}
      sortOptions={resolvedSortOptions}
      searchOnlySortOptions={searchOnlySortOptions}
      searchDefaultSort={enableRelevanceSort ? 'relevance' : undefined}
      showSearch={showSearch}
      showSort={showSort}
      enableHashtagSearch={enableHashtagSearch}
      filters={filters}
    />
  )
}

/** The time range, bounded while the Hacker News filter is on. */
function PostTimeRangeFilter({ showHackerNewsFilter }: { showHackerNewsFilter: boolean }) {
  const { params } = useFilterForm()
  const config = useHackerNewsConfig()
  if (
    !showHackerNewsFilter ||
    !config.references_visible ||
    params.get(HACKER_NEWS_FILTER_PARAM) !== '1'
  ) {
    return <PostTimeRangeSelect />
  }
  const cap = POST_TIME_RANGES.indexOf(config.post_time_range_cap)
  return (
    <PostTimeRangeSelect
      preserveDefault
      options={POST_TIME_RANGES.filter((_, index) => index <= cap)}
      value={hackerNewsPostTimeRange(params.get('time_range'), config.post_time_range_cap)}
    />
  )
}
