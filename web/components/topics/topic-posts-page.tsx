import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { getPosts } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { PostList } from '@/components/posts/post-list'
import { PostFilters } from '@/components/posts/post-filters'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { postTimeRangeParams } from '@/lib/posts/time-range'
import { getTopicPostSort, topicPostSortOptions } from './topic-post-sort'

interface TopicPostsPageProps {
  stream?: boolean
  id: string
  searchParams?: Record<string, string | string[] | undefined>
}

export async function renderTopicPostsPage({ stream, id, searchParams }: TopicPostsPageProps) {
  const [t, currentUser] = await Promise.all([getTranslations(), getCurrentUser()])
  const sort = getTopicPostSort(searchParams?.sort, currentUser)
  const q = typeof searchParams?.q === 'string' ? searchParams.q : undefined
  const hideDownCount = !canCurrentUserSeeDownvotes(currentUser)
  const queryParams = {
    topics: id,
    ...(q ? { q } : {}),
    ...postTimeRangeParams(searchParams?.time_range),
    sort,
    limit: 25,
  }
  const request = getPosts({ searchParams: queryParams }).catch((err: unknown) => {
    const message = getListSearchErrorMessage(err)
    if (!message) throw err
    return { error: message }
  })
  if (stream && currentUser) observeSectionRequest(request, 'topic-posts')

  const filtersNode = (
    <div className='min-h-11 sm:min-h-9'>
      <PostFilters
        sortOptions={topicPostSortOptions(t)}
        defaultSort={getTopicPostSort(undefined, currentUser)}
        showTimeRange
      />
    </div>
  )

  return (
    <div className='space-y-4'>
      {filtersNode}
      {await renderStreamedSection(!!stream && !!currentUser, request, t, dataResult =>
        isListSearchErrorResult(dataResult) ? (
          <ListSearchError
            t={t}
            message={dataResult.error}
          />
        ) : (
          <PostList
            impressions={{ list_kind: 'topic_posts', list_id: id }}
            data={dataResult}
            nextPageEndpoint='/api/v1/posts'
            nextPageParams={queryParams}
            filterReviewTopicIds={[id]}
            hideDownCount={hideDownCount}
          />
        ),
      )}
    </div>
  )
}
