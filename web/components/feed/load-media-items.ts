import type { getHackerNewsConfig } from '@/lib/api/server/hacker-news-config'
import { getListSearchErrorMessage } from '@/lib/api/list-search-error'
import { HACKER_NEWS_FILTER_PARAM } from '@/components/hacker-news/hacker-news-filter-param'
import { getRssFeedItems } from '@/lib/api/server'
import { joinSearchParamValues } from '@/lib/search-param-values'
import { INLINE_READING_PAGE_SIZE, isInlineNewsReading } from '@/lib/preferences/news-reading-view'
const MEDIA_ITEM_LISTING_LIMIT = 25

export async function loadMediaItems(
  params: Record<string, string | string[] | undefined>,
  mediaType: 'article' | 'audio' | 'video',
  includeTopics: boolean | undefined,
  configPromise: ReturnType<typeof getHackerNewsConfig>,
) {
  const q = typeof params.q === 'string' ? params.q : undefined
  const topics = includeTopics ? joinSearchParamValues(params.topics) : undefined
  const filter = params[HACKER_NEWS_FILTER_PARAM] === '1' ? await configPromise : undefined
  const queryParams = {
    ...(params.unread === '1' ? { read: false } : {}),
    ...(q ? { q } : {}),
    ...(topics ? { topics } : {}),
    ...(filter?.references_visible ? { has_hacker_news_references: true } : {}),
    media_type: mediaType,
    limit: isInlineNewsReading(params) ? INLINE_READING_PAGE_SIZE : MEDIA_ITEM_LISTING_LIMIT,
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
