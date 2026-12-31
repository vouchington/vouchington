import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { NewsListRows } from '@/components/news/news-list-skeleton'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { NewsHistoryProvider, NewsHistorySlot } from '@/components/news/news-history-slot'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import type { ReactNode } from 'react'
import type { MessageKey } from '@ts-shared/ui-messages'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { DiscoveryAsides } from '@/components/asides/discovery-asides'
import { loadMediaItems } from './load-media-items'
import {
  MediaItemListingView,
  type MediaItemListingDataPw,
  type MediaItemListingPath,
  type MediaItemListingRouteKey,
} from '@/components/feed/media-item-listing-view'
import { NewsItemClusterList } from '@/components/news/news-item-cluster-list'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { ListSearchError } from '@/components/shared/list-search-error'
import { isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import type { ItemListInput } from '@vouchington/utils/json-ld'
import { createCollectionPageSchema, createItemListSchema } from '@/lib/seo/structured-data'
import type { RssFeedItemsFeedResponseBody } from '@/types/rss-feed-items'
import { isInlineNewsReading } from '@/lib/preferences/news-reading-view'

const NEXT_PAGE_ENDPOINT = '/api/v1/rss-feed-items'

export interface MediaItemListingPageConfig {
  searchParams: Promise<Record<string, string | string[] | undefined>>
  mediaType: 'article' | 'audio' | 'video'
  path: MediaItemListingPath
  titleKey: MessageKey
  descriptionKey: MessageKey
  routeKey: MediaItemListingRouteKey
  includeTopics?: boolean
  dataPw?: MediaItemListingDataPw
  headerActions: () => ReactNode | Promise<ReactNode>
}

function MediaItemListingAside() {
  return (
    <SessionSuspense>
      <DiscoveryAsides />
    </SessionSuspense>
  )
}

function NewsListingAside() {
  return (
    <>
      <RecentlyViewedAside inline />
      <MediaItemListingAside />
    </>
  )
}

function SessionListingAside() {
  return (
    <>
      <NewsHistorySlot />
      <MediaItemListingAside />
    </>
  )
}

function mediaItemListEntries(data: RssFeedItemsFeedResponseBody | null): ItemListInput[] {
  return (data?.results ?? []).slice(0, 10).reduce<ItemListInput[]>((acc, result) => {
    const item = data?.rss_feed_items[result.entity_id ?? result.id]
    if (item !== undefined)
      acc.push({ name: item.data.title ?? item.rss_feed.title, url: item.url.url })
    return acc
  }, [])
}

export async function MediaItemListingPage(config: MediaItemListingPageConfig) {
  const params = await config.searchParams
  const inline = isInlineNewsReading(params)
  const configPromise = getHackerNewsConfig()
  const translations = getTranslations()
  const request = loadMediaItems(params, config.mediaType, config.includeTopics, configPromise)
  const viewer = getCurrentUser()
  const actions = config.headerActions()
  observeSectionRequest(request, 'feed/media-item-listing', viewer)
  if (actions instanceof Promise) observeSectionRequest(actions, 'media-header', viewer)
  const [t, hnConfig, currentUser] = await Promise.all([translations, configPromise, viewer])
  const anonymous = currentUser ? null : await Promise.all([request, actions])
  const anonymousItems = anonymous?.[0]
  const headerActions = anonymous
    ? anonymous[1]
    : actions instanceof Promise
      ? await renderStreamedSection(
          true,
          actions,
          t,
          value => value,
          <div
            aria-hidden
            className='h-9 w-64 max-w-full'
          />,
        )
      : actions
  const breadcrumbItems = buildBreadcrumbsForPath(config.path, {
    isAuthenticated: !!currentUser,
    userRoles: currentUser?.roles ?? [],
    tail: [{ nameKey: config.titleKey, path: config.path }],
  })

  const news = config.routeKey === 'news'
  const modal = (
    <RssFeedItemModal
      pathname={config.path}
      searchParams={params}
    />
  )
  const listing = (
    <MediaItemListingView
      aside={news ? (currentUser ? NewsListingAside : SessionListingAside) : MediaItemListingAside}
      collectionSchema={createCollectionPageSchema({
        title: t(config.titleKey),
        description: t(config.descriptionKey),
        path: config.path,
      })}
      breadcrumbSchema={
        breadcrumbItems.length > 0 ? createBreadcrumbSchema(breadcrumbItems, t) : null
      }
      itemListSchema={
        anonymousItems
          ? createItemListSchema(
              mediaItemListEntries(
                isListSearchErrorResult(anonymousItems.dataResult)
                  ? null
                  : anonymousItems.dataResult,
              ),
              t(config.titleKey),
            )
          : null
      }
      breadcrumbItems={breadcrumbItems}
      routeKey={config.routeKey}
      inline={inline}
      headerActions={headerActions}
      dataPw={config.dataPw}
      feed={await renderStreamedSection(
        !!currentUser,
        request,
        t,
        ({ queryParams, dataResult }) => {
          const hasSearchError = isListSearchErrorResult(dataResult)
          const searchError = hasSearchError ? dataResult.error : null
          const data = hasSearchError ? null : dataResult
          return data ? (
            <NewsItemClusterList
              impressions={{ list_kind: 'news' }}
              data={projectMediaListing(data, inline)}
              inline={inline}
              nextPageEndpoint={NEXT_PAGE_ENDPOINT}
              nextPageParams={{
                ...queryParams,
              }}
            >
              {modal}
            </NewsItemClusterList>
          ) : (
            <>
              <ListSearchError
                t={t}
                message={searchError ?? t('extracted.shared.listSearchError.searchFailed_01ee45e5')}
              />
              {modal}
            </>
          )
        },
        <NewsListRows />,
      )}
    />
  )
  return (
    <HackerNewsConfigProvider initialConfig={hnConfig}>
      {news ? (
        <NewsHistoryProvider>
          {!currentUser && <RecentlyViewedAside />}
          {listing}
        </NewsHistoryProvider>
      ) : (
        listing
      )}
    </HackerNewsConfigProvider>
  )
}
