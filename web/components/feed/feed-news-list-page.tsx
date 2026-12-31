import { observeSectionRequest, renderStreamedSection } from '@/components/shared/stream-section'
import { NewsListRows } from '@/components/news/news-list-skeleton'
import { RecentlyViewedAside } from '@/components/news/recently-viewed-aside'
import { HackerNewsConfigProvider } from '@/components/hacker-news/hacker-news-config-provider'
import { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
/**
 * Feed news list page component (Server Component)
 * Fetches RSS feed items and renders tabs, sub-filters, and list
 */
import { projectMediaListing } from '@/lib/view-models/media-listing'
import type { ReactNode } from 'react'
import { getRssFeedItemsFeed } from '@/lib/api/server'
import { FeedTopSection } from './feed-top-section'
import { FeedViewToggle } from './feed-view-toggle'
import { NewsFilters } from '@/components/news/news-filters'
import { HACKER_NEWS_FILTER_PARAM } from '@/components/hacker-news/hacker-news-filter-param'
import { NewsItemClusterList } from '@/components/news/news-item-cluster-list'
import { ListSearchError } from '@/components/shared/list-search-error'
import { FEED_PAGE_LIMIT } from '@/lib/feed-route-configs'
import { RssFeedItemModal } from '@/components/rss-feed-items/rss-feed-item-modal'
import { getListSearchErrorMessage, isListSearchErrorResult } from '@/lib/api/list-search-error'
import { getTranslations } from '@/lib/i18n/get-translations'
import { type MediaFeedRouteConfig, getMediaFeedEmptyState } from './feed-media-empty-states'
import { INLINE_READING_PAGE_SIZE, isInlineNewsReading } from '@/lib/preferences/news-reading-view'

interface FeedNewsListPageProps {
  config: MediaFeedRouteConfig
  searchParams: Record<string, string | string[] | undefined>
  action?: ReactNode
}

const mediaTypeByCategory: Record<MediaFeedRouteConfig['category'], string> = {
  news: 'article',
  podcasts: 'audio',
  videos: 'video',
}

export async function FeedNewsListPage({ config, searchParams, action }: FeedNewsListPageProps) {
  const endpoint = `/api/v1/feeds/rss_feed_items/${config.feedType}`
  const inline = isInlineNewsReading(searchParams)
  const query = typeof searchParams.q === 'string' ? searchParams.q : undefined
  const mediaType = mediaTypeByCategory[config.category]
  const configPromise = getHackerNewsConfig()
  async function loadItems() {
    const filter = searchParams[HACKER_NEWS_FILTER_PARAM] === '1' ? await configPromise : undefined
    const queryParams = {
      limit: inline ? INLINE_READING_PAGE_SIZE : FEED_PAGE_LIMIT,
      ...(inline ? { include_content: true } : {}),
      ...(searchParams.unread === '1' ? { read: false } : {}),
      ...(query ? { q: query } : {}),
      ...(mediaType ? { media_type: mediaType } : {}),
      ...(filter?.references_visible ? { has_hacker_news_references: true } : {}),
    }
    const dataResult = await getRssFeedItemsFeed(config.feedType, {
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
  observeSectionRequest(request, 'feed/feed-news-list')
  const [t, hnConfig] = await Promise.all([translations, configPromise])
  const emptyState = getMediaFeedEmptyState(config.feedType, config.category, t)

  const modal = (
    <RssFeedItemModal
      pathname={config.path}
      searchParams={searchParams}
    />
  )
  return (
    <HackerNewsConfigProvider initialConfig={hnConfig}>
      <div className='space-y-4'>
        {config.category === 'news' && <RecentlyViewedAside />}
        <FeedTopSection
          category={config.category}
          activeFilterPath={config.path}
          filters={
            <NewsFilters
              searchKind={config.category === 'podcasts' ? 'podcast-episodes' : config.category}
              showHackerNewsFilter
            />
          }
          viewToggle={<FeedViewToggle inline={inline} />}
          action={action}
        />
        {await renderStreamedSection(
          true,
          request,
          t,
          ({ queryParams, dataResult }) => {
            const hasSearchError = isListSearchErrorResult(dataResult)
            const searchError = hasSearchError ? dataResult.error : null
            const data = hasSearchError ? null : dataResult

            return data ? (
              <NewsItemClusterList
                impressions={{ list_kind: 'feed_news' }}
                data={projectMediaListing(data, inline)}
                inline={inline}
                nextPageEndpoint={endpoint}
                nextPageParams={queryParams}
                emptyState={emptyState}
              >
                {modal}
              </NewsItemClusterList>
            ) : (
              <>
                <ListSearchError
                  t={t}
                  message={
                    searchError ?? t('extracted.shared.listSearchError.searchFailed_01ee45e5')
                  }
                />
                {modal}
              </>
            )
          },
          <NewsListRows />,
        )}
      </div>
    </HackerNewsConfigProvider>
  )
}
