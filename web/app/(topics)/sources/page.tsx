import type { Metadata } from 'next'
import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { SourceListRows } from '@/components/sources/source-list-skeleton'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { SourcesFilterForm } from '@/components/topics/sources-filter-form'
import { SubmitSourceButton } from '@/components/sources/submit-source-dialog'
import { EmptyState } from '@/components/shared/empty-state'
import { ListSearchError } from '@/components/shared/list-search-error'
import { SourcesListClient } from '@/components/sources/sources-list-client'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { createTranslatedPageMetadata } from '@/lib/seo/translated-page-metadata'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCollectionPageSchema, createItemListSchema } from '@/lib/seo/structured-data'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { PageWithAside } from '@/components/page-with-aside'
import { PageHeader } from '@/components/shared/page-header'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { getTranslations } from '@/lib/i18n/get-translations'

export function generateMetadata(): Promise<Metadata> {
  return createTranslatedPageMetadata({
    titleKey: 'extracted.sources.page.sources_caf85b08',
    descriptionKey: 'shared.pages.descriptions.sources',
    path: '/sources',
  })
}

export const dynamic = 'force-dynamic'

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SourcesPage({ searchParams }: PageProps) {
  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q : undefined
  const publisherType =
    typeof params.publisher_type === 'string' ? params.publisher_type : undefined

  const translations = getTranslations()
  const request = getRssFeeds({
    searchParams: {
      q,
      publisher_type: publisherType,
      include_descendants: true,
      enabled: true,
      apply_mutes: true,
    },
  }).catch(async (err: unknown) => {
    const message = getListSearchErrorMessage(err, await translations)
    if (!message) throw err
    return { error: message }
  })
  const viewer = getCurrentUser()
  observeSectionRequest(request, 'sources/source-list', viewer)
  const [t, currentUser] = await Promise.all([translations, viewer])
  // Structured data is for signed-out documents, which wait for the list anyway.
  const anonymousResult = currentUser ? null : await request
  const anonymousFeeds =
    anonymousResult && !isListSearchErrorResult(anonymousResult) ? anonymousResult : null

  const breadcrumbItems = buildBreadcrumbsForPath('/sources', {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ name: t('extracted.communities.communityNav.sources_caf85b08'), path: '/sources' }],
  })

  return (
    <PageWithAside showFooter={false}>
      <div className='space-y-4'>
        <AnonymousStructuredDataScript
          data={createCollectionPageSchema({
            title: t('extracted.sources.page.sources_caf85b08'),
            description: t('shared.pages.descriptions.sources'),
            path: '/sources',
          })}
        />
        {breadcrumbItems.length > 0 && (
          <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
        )}
        {anonymousFeeds && (
          <AnonymousStructuredDataScript
            data={createItemListSchema(
              anonymousFeeds.results.slice(0, 10).map(feed => ({
                name: feed.title,
                url: feed.home_page_url?.url ?? feed.rss_feed_url.url,
              })),
              t('extracted.sources.page.sources_caf85b08'),
            )}
          />
        )}
        <Breadcrumbs items={breadcrumbItems} />
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between pr-12'>
          <PageHeader
            title={t('extracted.sources.page.sources_caf85b08')}
            description={t('extracted.sources.page.browseRssFeedsJumpIntoTheLinked_9c1f4b52')}
          />
          {currentUser && <SubmitSourceButton />}
        </div>

        <SourcesFilterForm defaultPublisherType={publisherType} />

        {await renderStreamedSection(
          !!currentUser,
          request,
          t,
          result => {
            const feeds = isListSearchErrorResult(result) ? null : result
            return (
              <div className='space-y-4'>
                {isListSearchErrorResult(result) && (
                  <ListSearchError
                    t={t}
                    message={result.error}
                  />
                )}
                {feeds && feeds.results.length === 0 && (
                  <EmptyState
                    title={t('extracted.sources.page.noSourcesFound_183845bf')}
                    description={
                      q || publisherType
                        ? t('extracted.sources.page.noSourcesMatchYourFiltersTry_bb4063ac')
                        : t('extracted.sources.page.noRssSourcesHaveBeenAdded_14f0c6db')
                    }
                    icon='search'
                  />
                )}
                {feeds && feeds.results.length > 0 && (
                  <SourcesListClient
                    initialData={feeds}
                    searchParams={{ q, publisherType }}
                  />
                )}
              </div>
            )
          },
          <SourceListRows />,
        )}
      </div>
    </PageWithAside>
  )
}
