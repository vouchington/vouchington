'use client'

import { getPaginatedQueryKey } from '@vouchington/api-client/paginated-list'
import { useReaderImpressions } from '@/lib/api/client/reader-impression'

import Link from 'next/link'
import { mergePageResultsById } from '@ts-shared/utils/collections'
import { EmptyState } from '@/components/shared/empty-state'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { usePaginatedList, type PaginatedListParams } from '@/hooks/use-paginated-list'
import { getPaginatedPage } from '@/lib/api/client/paginated'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { PostsResponseBody } from '@/types/api-responses'
import { formatTopicExperienceDate } from './topic-experience-date'
import {
  topicExperienceOutcomeColor,
  topicExperienceOutcomeLabel,
} from './topic-experience-outcomes'
import { toTopicExperiencePage } from './topic-experience-rows'
import { TopicExperienceTimeline } from './topic-experience-timeline'

export function TopicExperienceList({
  initialPage,
  query,
}: {
  initialPage: ReturnType<typeof toTopicExperiencePage>
  query: PaginatedListParams
}) {
  const t = useTranslations()
  const locale = useUiLocale()
  const { pages, hasNextPage, endCursor, loadMore, loadingMore, fetchError, clearError, resetKey } =
    usePaginatedList(initialPage, '/api/v1/posts', query, {
      fetchPage: async (_endpoint, params) =>
        toTopicExperiencePage(await getPaginatedPage<PostsResponseBody>('/api/v1/posts', params)),
    })
  const rows = mergePageResultsById(pages)

  const observeList = useReaderImpressions(
    {
      list_kind: 'topic_posts',
      list_id: typeof query.experience_topic === 'string' ? query.experience_topic : undefined,
    },
    'post',
    getPaginatedQueryKey('/api/v1/posts', query),
    rows.map(row => row.id),
  )
  return (
    <InfiniteScroll
      hasNextPage={hasNextPage}
      endCursor={endCursor}
      onLoadMore={loadMore}
      loadingMore={loadingMore}
      fetchError={fetchError}
      clearError={clearError}
      resetKey={resetKey}
      itemCount={rows.length}
      emptyState={
        <EmptyState
          title={t('shared.topicExperiences.empty')}
          description={t('extracted.posts.postList.tryAdjustingYourSearchOrFilters_54f7b4c2')}
        />
      }
    >
      {rows.length > 0 && <TopicExperienceTimeline rows={rows} />}
      <ul
        ref={observeList}
        className='divide-y rounded-md border'
      >
        {rows.map(row => (
          <li key={row.id}>
            <Link
              href={row.href}
              prefetch={false}
              className='block space-y-1 rounded-md px-4 py-3 hover:bg-muted focus-visible:bg-muted'
            >
              <div
                className='break-words font-medium'
                lang={row.language}
                dir='auto'
              >
                {row.title || t('shared.topicExperiences.untitled')}
              </div>
              <div className='flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground'>
                <span
                  className={`size-2 shrink-0 rounded-full ${topicExperienceOutcomeColor(row.outcome)}`}
                />
                {row.outcomeText ? (
                  <span
                    className='break-all'
                    lang={row.language}
                    dir='auto'
                  >
                    {row.outcomeText}
                  </span>
                ) : (
                  <span>{topicExperienceOutcomeLabel(row.outcome, t)}</span>
                )}
                <span>
                  {formatTopicExperienceDate(row, locale) ?? t('shared.topicExperiences.noDate')}
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </InfiniteScroll>
  )
}
