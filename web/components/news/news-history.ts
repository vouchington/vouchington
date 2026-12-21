import type { RssFeedItem } from '@/types/rss-feed-items'
import { decodeHtmlEntities } from '@ts-shared/utils/html'

export const NEWS_HISTORY_LIMIT = 5

export function projectNewsHistory(items: RssFeedItem[]) {
  return items.slice(0, NEWS_HISTORY_LIMIT).map(item => ({
    id: item.id,
    title: decodeHtmlEntities(item.data.title?.trim() || item.rss_feed.title),
    language: item.lingua_rs_detected_language,
  }))
}

export type NewsHistoryItems = ReturnType<typeof projectNewsHistory>
