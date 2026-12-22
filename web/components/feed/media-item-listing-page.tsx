import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { NewsListRows } from '@/components/news/news-list-skeleton'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { NewsHistoryProvider } from '@/components/news/news-history-slot'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { projectMediaListing } from '@/lib/view-models/media-listing'
import type { ReactNode } from 'react'
import {
  MediaItemListingAside,
  NewsListingAside,
  SessionListingAside,
} from './media-listing-asides'
import {
  MediaItemListingView,
  type MediaItemListingDataPw,
  type MediaItemListingPath,
  type MediaItemListingRouteKey,
} from '@/components/feed/media-item-listing-view'
import { NewsItemClusterList } from '@/components/news/news-item-cluster-list'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { ListSearchError } from '@/components/shared/list-search-error'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { HACKER_NEWS_FILTER_PARAM } from '@/components/hacker-news/hacker-news-filter-param'
import { getRssFeedItems } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { getTranslations } from '@/lib/i18n/get-translations'
import { buildBreadcrumbsForPath } from '@/lib/navigation/breadcrumbs'
import { joinSearchParamValues } from '@/lib/search-param-values'
import { createBreadcrumbSchema } from '@/lib/seo/structured-data-breadcrumbs'
import type { ItemListInput } from '@vouchington/utils/json-ld'
import { createCollectionPageSchema, createItemListSchema } from '@/lib/seo/structured-data'
import type { RssFeedItemsFeedResponseBody } from '@/types/rss-feed-items'

const MEDIA_ITEM_LISTING_LIMIT = 25
const NEXT_PAGE_ENDPOINT = '/api/v1/rss-feed-items'

export interface MediaItemListingPageConfig {
  searchParams: Promise<Record<string, string | string[] | undefined>>
  mediaType: 'article' | 'audio' | 'video'
  path: MediaItemListingPath
  titleKey: string
  description: string
  routeKey: MediaItemListingRouteKey
  includeTopics?: boolean
  dataPw?: MediaItemListingDataPw
  headerActions: () => ReactNode | Promise<ReactNode>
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
  const q = typeof params.q === 'string' ? params.q : undefined
  const topics = config.includeTopics ? joinSearchParamValues(params.topics) : undefined
  const configPromise = getHackerNewsConfig()
  async function loadItems() {
    const filter = params[HACKER_NEWS_FILTER_PARAM] === '1' ? await configPromise : undefined
    const queryParams = {
      ...(q ? { q } : {}),
      ...(topics ? { topics } : {}),
      ...(filter?.references_visible ? { has_hacker_news_references: true } : {}),
      media_type: config.mediaType,
      limit: MEDIA_ITEM_LISTING_LIMIT,
    }
    const dataResult = await getRssFeedItems({
      searchParams: queryParams,
    }).catch((err: unknown) => {
      const message = getListSearchErrorMessage(err)
      if (!message) throw err
      return { error: message }
    })
    return { queryParams, dataResult }
  }

  const translations = getTranslations()
  const request = loadItems()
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
        description: config.description,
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
              data={projectMediaListing(data)}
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
                message={searchError ?? 'Search failed'}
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
