import { RequestSection } from '@/components/shared/request-section'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { SequentialSuspense } from '@/components/sequential-suspense'
import { observeSectionRequest, sectionError } from '@/components/shared/stream-section'
import { TopicSummarySkeleton, TopicRowsSkeleton } from './topic-section-skeletons'
import { getPosts, getTopicExperienceSummary } from '@/lib/api/server'
import { PostFilters } from '@/components/posts/post-filters'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { postTimeRangeParams } from '@/lib/posts/time-range'
import { getStandardPostSort } from './topic-post-sort'
import { TopicExperienceList } from './topic-experience-list'
import { TopicExperienceSummary } from './topic-experience-summary'
import { toTopicExperiencePage } from './topic-experience-rows'

export async function renderTopicExperiencesPage({
  stream,
  hasExperiences,
  id,
  slug,
  searchParams,
}: {
  stream?: boolean
  hasExperiences?: boolean
  id: string
  slug: string
  searchParams?: Record<string, string | string[] | undefined>
}) {
  const q = typeof searchParams?.q === 'string' ? searchParams.q : undefined
  const sort = getStandardPostSort(searchParams?.sort)
  const queryParams = {
    experience_topic: id,
    post_types: 'experience',
    ...(q ? { q } : {}),
    ...postTimeRangeParams(searchParams?.time_range),
    sort,
    limit: 25,
  }
  const posts = getPosts({ searchParams: queryParams }).catch((err: unknown) => {
    const message = getListSearchErrorMessage(err)
    if (!message) throw err
    return { error: message }
  })
  const summary = getTopicExperienceSummary(slug)
  const viewerRequest = stream ? getCurrentUser() : null
  if (viewerRequest) {
    observeSectionRequest(posts, 'topic-experiences', viewerRequest)
    observeSectionRequest(summary, 'topic-summary', viewerRequest)
  }
  const [t, locale, viewer] = await Promise.all([
    getTranslations(),
    getResolvedUiLocale(),
    viewerRequest,
    stream ? null : posts,
    stream ? null : summary,
  ])
  const renderSummary = (data: Awaited<typeof summary>) => (
    <TopicExperienceSummary
      summary={data}
      locale={locale}
      t={t}
    />
  )
  const renderPosts = (dataResult: Awaited<typeof posts>) =>
    isListSearchErrorResult(dataResult) ? (
      <ListSearchError
        t={t}
        message={dataResult.error}
      />
    ) : (
      <TopicExperienceList
        initialPage={toTopicExperiencePage(dataResult)}
        query={queryParams}
      />
    )
  const filters = (
    <div className='min-h-11'>
      <PostFilters
        defaultSort={sort}
        showTimeRange
      />
    </div>
  )
  if (!viewer) {
    const [data, counts] = await Promise.all([posts, summary])
    return (
      <div className='space-y-4'>
        {renderSummary(counts)}
        {filters}
        {renderPosts(data)}
      </div>
    )
  }
  const error = sectionError(t)
  return (
    <div className='space-y-4'>
      <SequentialSuspense fallback={hasExperiences ? <TopicSummarySkeleton /> : null}>
        <RequestSection
          request={summary}
          render={renderSummary}
          error={error}
        />
        {filters}
        <SessionSuspense fallback={hasExperiences ? <TopicRowsSkeleton /> : null}>
          <RequestSection
            request={posts}
            render={renderPosts}
            error={error}
          />
        </SessionSuspense>
      </SequentialSuspense>
    </div>
  )
}
