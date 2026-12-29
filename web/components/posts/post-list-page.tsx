import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { PostListRows } from '@/components/posts/post-list-skeleton'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
/**
 * Post list page component (Server Component)
 * Fetches posts data and renders filters, sort, and list
 */

import { getPosts } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { canCurrentUserSeeDownvotes } from '@/lib/permissions/can-see-downvotes'
import { PostFilters } from './post-filters'
import { PostList } from './post-list'
import { PostViewToggle } from './post-view-toggle'
import type { PostRouteConfig } from '@/lib/route-configs'
import type { BuiltInExperienceTemplateKey } from '@ts-shared/experiences'
import { experienceCreateHref } from '@ts-shared/route-classification/experience-links'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCollectionPageSchema } from '@/lib/seo/structured-data'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { PageWithAside } from '@/components/page-with-aside'
import { PostsDiscoveryAside } from '@/components/asides/posts-discovery-aside'
import { PostListTopSection } from './post-list-top-section'
import { PostListEmptyState } from './post-list-empty-state'
import { joinSearchParamValues } from '@/lib/search-param-values'
import { hackerNewsPostTimeRange, postTimeRangeParams } from '@/lib/posts/time-range'
import { HACKER_NEWS_FILTER_PARAM } from '@/components/hacker-news/hacker-news-filter-param'
import type { ReactNode } from 'react'

interface PostListPageProps {
  config: PostRouteConfig
  searchParams: Promise<Record<string, string | string[] | undefined>>
  beforePosts?: ReactNode
  /** Limits the list to experiences written with one template. */
  experienceTemplate?: BuiltInExperienceTemplateKey
}

export async function PostListPage({
  config,
  searchParams,
  beforePosts,
  experienceTemplate,
}: PostListPageProps) {
  const params = await searchParams

  const q = typeof params.q === 'string' ? params.q : undefined
  const topics = joinSearchParamValues(params.topics)
  const sort = typeof params.sort === 'string' ? params.sort : 'hot'
  const postTypes = config.postTypes?.join(',')
  const configPromise = getHackerNewsConfig()
  async function loadPosts() {
    const filter = params[HACKER_NEWS_FILTER_PARAM] === '1' ? await configPromise : undefined
    const queryParams = {
      ...(q ? { q } : {}),
      ...(topics ? { topics } : {}),
      ...(postTypes ? { post_types: postTypes } : {}),
      ...(experienceTemplate ? { experience_template_key: experienceTemplate } : {}),
      ...(filter?.references_visible
        ? { time_range: hackerNewsPostTimeRange(params.time_range, filter.post_time_range_cap) }
        : postTimeRangeParams(params.time_range)),
      ...(filter?.references_visible ? { has_hacker_news_references: true } : {}),
      sort,
      limit: 25,
    }

    const dataResult = await getPosts({ searchParams: queryParams }).catch((err: unknown) => {
      const message = getListSearchErrorMessage(err)
      if (!message) throw err
      return { error: message }
    })
    return { queryParams, dataResult }
  }

  const translations = getTranslations()
  const request = loadPosts()
  const viewer = getCurrentUser()
  observeSectionRequest(request, 'posts/post-list', viewer)
  const [t, hnConfig, currentUser] = await Promise.all([translations, configPromise, viewer])
  const emptyState = (
    <PostListEmptyState
      config={config}
      isAuthenticated={!!currentUser}
      hasSearch={!!q || !!topics}
      createHref={experienceTemplate && experienceCreateHref(experienceTemplate)}
      t={t}
    />
  )

  const breadcrumbItems = buildBreadcrumbsForPath(`/${config.pluralPath}`, {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ nameKey: config.title, path: `/${config.pluralPath}` }],
  })

  return (
    <HackerNewsConfigProvider initialConfig={hnConfig}>
      <PageWithAside aside={PostsDiscoveryAside}>
        <div className='space-y-4'>
          <AnonymousStructuredDataScript
            data={createCollectionPageSchema({
              title: t(config.title),
              description: t(config.description),
              path: `/${config.pluralPath}`,
            })}
          />
          {breadcrumbItems.length > 0 && (
            <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
          )}

          <PostListTopSection
            config={config}
            filters={
              <PostFilters
                defaultSort='hot'
                showTimeRange
                showHackerNewsFilter
              />
            }
            viewToggle={<PostViewToggle />}
            isAuthenticated={!!currentUser}
            userRoles={currentUser?.roles ?? []}
          />

          {beforePosts}

          {await renderStreamedSection(
            !!currentUser,
            request,
            t,
            ({ queryParams, dataResult }) => {
              const hasSearchError = isListSearchErrorResult(dataResult)
              const searchError = hasSearchError ? dataResult.error : null
              const data = hasSearchError ? null : dataResult

              return data ? (
                <PostList
                  impressions={{ list_kind: 'posts' }}
                  data={data}
                  nextPageEndpoint='/api/v1/posts'
                  nextPageParams={queryParams}
                  emptyState={emptyState}
                  hideDownCount={!canCurrentUserSeeDownvotes(currentUser)}
                />
              ) : (
                <ListSearchError
                  t={t}
                  message={
                    searchError ?? t('extracted.shared.listSearchError.searchFailed_01ee45e5')
                  }
                />
              )
            },
            <PostListRows />,
          )}
        </div>
      </PageWithAside>
    </HackerNewsConfigProvider>
  )
}
