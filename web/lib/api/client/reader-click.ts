import type { MouseEvent } from 'react'
import type { AnalyticsEvent } from '@ts-shared/utils/analytics-event'
import type { UrlEmbed } from '@/types/api-responses'
import type { RssFeedItem } from '@/types/rss-feed-items'
import { isExternalHref } from '@/lib/url/utm'
import { queueEvent } from './events'

type ReaderClick = Exclude<
  Extract<AnalyticsEvent, { type: 'click' }>,
  { page_kind: 'landing_page' }
>

export interface ArticleSource {
  itemId: string
  urlId: string
}

export function articleSource(
  item: Pick<RssFeedItem, 'id' | 'url' | 'media_type'>,
): ArticleSource | undefined {
  if (item.media_type && item.media_type !== 'article') return
  return { itemId: item.id, urlId: item.url.id }
}

export function articleLink(source: ArticleSource | undefined) {
  if (!source) return
  return readerClick({
    type: 'click',
    page_kind: 'rss_feed_item',
    page_id: source.itemId,
    target_kind: 'article_url',
    target_id: source.urlId,
  })
}

export function hackerNewsLink(pageKind: 'post' | 'rss_feed_item', pageId: string, id: number) {
  return {
    href: `https://news.ycombinator.com/item?id=${id}`,
    ...readerClick({
      type: 'click',
      page_kind: pageKind,
      page_id: pageId,
      target_kind: 'hacker_news',
      target_id: String(id),
    }),
  }
}

export function postArticleLink(postId: string | undefined, embed: UrlEmbed) {
  if (!postId || embed.media_type !== 'article' || !embed.rss_feed_item_id) return
  return readerClick({
    type: 'click',
    page_kind: 'post',
    page_id: postId,
    target_kind: 'rss_feed_item',
    target_id: embed.rss_feed_item_id,
  })
}

function readerClick(event: ReaderClick) {
  function observe(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button !== (e.type === 'auxclick' ? 1 : 0)) return
    if (isExternalHref(e.currentTarget.href)) queueEvent(event)
  }
  return { onClickCapture: observe, onAuxClickCapture: observe }
}
