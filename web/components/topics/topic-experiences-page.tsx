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

export async function TopicExperiencesPage({
  id,
  slug,
  searchParams,
}: {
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
  const [dataResult, summary, t, locale] = await Promise.all([
    getPosts({ searchParams: queryParams }).catch((err: unknown) => {
      const message = getListSearchErrorMessage(err)
      if (!message) throw err
      return { error: message }
    }),
    getTopicExperienceSummary(slug),
    getTranslations(),
    getResolvedUiLocale(),
  ])
  const hasSearchError = isListSearchErrorResult(dataResult)
  return (
    <div className='space-y-4'>
      <TopicExperienceSummary
        summary={summary}
        locale={locale}
        t={t}
      />
      <PostFilters
        defaultSort={sort}
        showTimeRange
      />
      {hasSearchError ? (
        <ListSearchError
          t={t}
          message={dataResult.error}
        />
      ) : (
        <TopicExperienceList
          initialPage={toTopicExperiencePage(dataResult)}
          query={queryParams}
        />
      )}
    </div>
  )
}
