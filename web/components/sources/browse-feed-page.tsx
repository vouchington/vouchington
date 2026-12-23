import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { PodcastListRows } from '@/components/podcasts/podcast-list-skeleton'
import { SourceListRows } from '@/components/sources/source-list-skeleton'
import type { MessageKey } from '@ts-shared/ui-messages'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { BrowseFeedResults } from '@/components/sources/browse-feed-results'
import { getRssFeeds } from '@/lib/api/server/rss-feeds'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import { createCollectionPageSchema, createItemListSchema } from '@/lib/seo/structured-data'
import { AnonymousStructuredDataScript } from '@/components/seo/anonymous-structured-data-script'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { PageWithAside } from '@/components/page-with-aside'
import { BrowsePageHeader, type BrowseRouteKey } from '@/components/shared/browse-page-header'
import { AddSourceButton } from '@/components/sources/add-source-button'
import type { AddSourceKind } from '@/components/sources/add-source-content'
import { getTranslations } from '@/lib/i18n/get-translations'
import type { ViewRssFeed } from '@/types/rss-feeds'

export interface BrowseFeedPageConfig {
  searchParams: Promise<Record<string, string | string[] | undefined>>
  feedType: 'video' | 'article' | 'podcast'
  path: '/channels' | '/news-sources' | '/podcasts'
  title: string
  collectionDescription: string
  listName: string
  routeKey: Extract<BrowseRouteKey, 'channels' | 'news-sources' | 'podcasts'>
  sourceKind: AddSourceKind
  listTestId?: 'channels-list' | 'news-sources-list' | 'podcasts-list'
  breadcrumb: { kind: 'literal'; name: string } | { kind: 'message'; key: MessageKey }
  emptyTitleKey: MessageKey
  emptySearchKey: MessageKey
  emptyDefaultKey: MessageKey
  showFooter: boolean
  includeHostnameElections: boolean
  itemTitle: 'title' | 'title-or-topic'
}

function itemName(feed: ViewRssFeed, itemTitle: BrowseFeedPageConfig['itemTitle']): string {
  if (itemTitle === 'title') return feed.title
  return feed.title ?? feed.topic?.name ?? 'Unknown'
}

export async function BrowseFeedPage({
  listTestId = 'channels-list',
  ...config
}: BrowseFeedPageConfig) {
  const params = await config.searchParams
  const q = typeof params.q === 'string' ? params.q : undefined

  const translations = getTranslations()
  const request = getRssFeeds({
    searchParams: {
      feed_type: config.feedType,
      discoverable: true,
      enabled: true,
      q,
      limit: 50,
    },
  }).catch((err: unknown) => {
    const message = getListSearchErrorMessage(err)
    if (!message) throw err
    return { error: message }
  })
  const viewer = getCurrentUser()
  observeSectionRequest(request, `sources/${config.routeKey}`, viewer)
  const [t, currentUser] = await Promise.all([translations, viewer])
  // Structured data is for signed-out documents, which wait for the list anyway.
  const anonymousResult = currentUser ? null : await request
  const anonymousFeeds =
    anonymousResult && !isListSearchErrorResult(anonymousResult) ? anonymousResult : null
  const breadcrumbName =
    config.breadcrumb.kind === 'message' ? t(config.breadcrumb.key) : config.breadcrumb.name

  const breadcrumbItems = buildBreadcrumbsForPath(config.path, {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ name: breadcrumbName, path: config.path }],
  })

  return (
    <PageWithAside showFooter={config.showFooter}>
      <div className='space-y-4'>
        <AnonymousStructuredDataScript
          data={createCollectionPageSchema({
            title: config.title,
            description: config.collectionDescription,
            path: config.path,
          })}
        />
        {breadcrumbItems.length > 0 && (
          <AnonymousStructuredDataScript data={createBreadcrumbSchema(breadcrumbItems, t)} />
        )}
        {anonymousFeeds && (
          <AnonymousStructuredDataScript
            data={createItemListSchema(
              anonymousFeeds.results.slice(0, 10).map(feed => ({
                name: itemName(feed, config.itemTitle),
                url: feed.home_page_url?.url ?? feed.rss_feed_url.url,
              })),
              config.listName,
            )}
          />
        )}
        <Breadcrumbs items={breadcrumbItems} />
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between'>
          <BrowsePageHeader routeKey={config.routeKey} />
          <AddSourceButton kind={config.sourceKind} />
        </div>
        {await renderStreamedSection(
          !!currentUser,
          request,
          t,
          result => (
            <BrowseFeedResults
              listTestId={listTestId}
              t={t}
              q={q}
              searchError={isListSearchErrorResult(result) ? result.error : null}
              feeds={isListSearchErrorResult(result) ? null : result}
              emptyTitleKey={config.emptyTitleKey}
              emptySearchKey={config.emptySearchKey}
              emptyDefaultKey={config.emptyDefaultKey}
              includeHostnameElections={config.includeHostnameElections}
            />
          ),
          config.feedType === 'podcast' ? <PodcastListRows /> : <SourceListRows />,
        )}
      </div>
    </PageWithAside>
  )
}
