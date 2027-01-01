'use client'

import { useCallback, type ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { NewsItemCardHeader } from '@/components/feed/news-item-card-header'
import type { NewsItemCardProps } from '@/components/feed/news-item-card'
import { MarkUnreadButton } from '@/components/shared/read-bookmark'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'
import { RssArticleContent } from '@/components/rss-feed-items/rss-article-content'
import { appendUtm, isExternalHref, OUTBOUND_UTM } from '@/lib/url/utm'
import { selectEmbedPreview } from '@/lib/embeds/embed-preview'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import type { RssFeedItem } from '@/types/rss-feed-items'

export type InlineArticleProps = Pick<
  NewsItemCardProps,
  'badge' | 'thumbnailUrl' | 'embed' | 'sharedByUser' | 'sharedAt' | 'shareNote' | 'bare'
> & {
  item: RssFeedItem
  initialRead: boolean
  /** Read in this session by scrolling past the end of the text. */
  marked: boolean
  /** Marked unread by hand, so reaching the end again does not mark it read. */
  keptUnread?: boolean
  observeEnd: (id: string, element: Element) => () => void
  contentHtml?: string
  /** The full text is still loading, so reaching the end does not mean it was read. */
  contentPending?: boolean
  /** Rendered between the text and the action row. */
  children?: ReactNode
  actions: (readAction: ReactNode) => ReactNode
}

/** One article of the inline reading view, on its own or inside a story. */
export function InlineArticle({
  item,
  initialRead,
  marked,
  keptUnread = false,
  observeEnd,
  contentHtml,
  contentPending = false,
  badge,
  thumbnailUrl,
  embed,
  sharedByUser,
  sharedAt,
  shareNote,
  bare = false,
  children,
  actions,
}: InlineArticleProps) {
  const { id } = item
  const { read, setRead, isAuthenticated, manuallyUnread } = useReadBookmark(
    'rss_feed_item',
    id,
    marked || initialRead,
  )
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const preview = selectEmbedPreview(embed, {
    title: item.data.title,
    description: item.data.description,
    thumbnailUrl,
    sourceUrl: item.url.url,
  })
  const title = preview.title ? decodeHtmlEntities(preview.title) : null
  const href = isExternalHref(item.url.url) ? appendUtm(item.url.url, OUTBOUND_UTM) : item.url.url
  const endRef = useCallback(
    (target: HTMLDivElement | null) => {
      return target && isAuthenticated && !read && !manuallyUnread && !keptUnread && !contentPending
        ? observeEnd(id, target)
        : undefined
    },
    [id, isAuthenticated, observeEnd, read, manuallyUnread, keptUnread, contentPending],
  )

  const body = (
    <>
      <NewsItemCardHeader
        item={item}
        badge={badge}
        sharedByUser={sharedByUser}
        sharedAt={sharedAt}
        shareNote={shareNote}
        isAuthenticated={isAuthenticated}
        outboundUrl={href}
        authoredTitle={title}
        onOpen={() => setRead(true)}
        inline
      />
      <CardContent className='space-y-4 pb-2'>
        <RssArticleContent
          item={item}
          embed={embed}
          thumbnailUrl={thumbnailUrl}
          contentHtml={contentHtml}
          t={t}
          uiLocale={uiLocale}
          deferMedia
          bare
        />
        {children}
      </CardContent>
      <CardContent className='pb-2 pt-0'>
        {actions(
          <MarkUnreadButton
            read={read}
            onClear={() => setRead(false)}
          />,
        )}
      </CardContent>
    </>
  )
  const tone = read ? 'relative bg-muted/30' : 'relative'

  return (
    <article
      data-pw='inline-news-item'
      data-rss-item-id={id}
      data-shortcut-row=''
      data-read={read || undefined}
      className={bare ? tone : undefined}
    >
      {bare ? body : <Card className={tone}>{body}</Card>}
      <div
        ref={endRef}
        className='h-px'
        aria-hidden
      />
    </article>
  )
}
