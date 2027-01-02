'use client'

import type { ReactNode, ElementType } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import { useAuth } from '@/lib/auth/context'
import { Card, CardContent } from '@/components/ui/card'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { FeedStyle } from '@/lib/preferences/shared'
import { RSS_ITEM_PARAM } from '@/lib/rss-item-modal'
import type { PublicUser } from '@/types/user'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import { getEffectiveContentLanguage } from '@ts-shared/languages/content-languages'
import { selectEmbedAudio, selectEmbedPreview } from '@/lib/embeds/embed-preview'
import type { UrlEmbed } from '@/types/api-responses/posts-topics-and-feeds'
import { appendUtm, isExternalHref, OUTBOUND_UTM } from '@/lib/url/utm'
import { NewsItemCardHeader } from './news-item-card-header'
import { NewsItemCardMedia } from './news-item-card-media'
import { MarkUnreadButton } from '@/components/shared/read-bookmark'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'
import type { ReportedNote } from '@/components/shared/reported-note'

export interface NewsItemCardProps {
  item: Pick<
    RssFeedItem,
    | 'id'
    | 'published_at'
    | 'media_type'
    | 'data'
    | 'url'
    | 'rss_feed'
    | 'categories'
    | 'lingua_rs_detected_language'
  >
  view?: FeedStyle
  badge?: ReactNode
  /** Proxied `/sideload/` thumbnail URL. Shown right-aligned in the summary block. */
  thumbnailUrl?: string
  /** Backend-selected crawl embed sidecar for this RSS item. */
  embed?: UrlEmbed
  sharedByUser?: Pick<PublicUser, 'id' | 'username' | 'account_type'>
  sharedAt?: string
  shareNote?: ReportedNote
  /** Optional content at the bottom of the card. Accepts a ReactNode or a render-prop
   *  receiving `modalHref` and the Mark unread control, which the caller places in its action row.
   *  Without a render-prop the card shows Mark unread on its own row. */
  footer?: ((modalHref: string, readAction: ReactNode) => ReactNode) | ReactNode
  /**
   * When true, renders without the Card border/bg/shadow wrapper — suitable for
   * member items nested inside a story Card. Internal padding and layout are unchanged.
   */
  bare?: boolean
  initialRead?: boolean
}

export function NewsItemCard({
  item,
  view = 'summary',
  badge,
  thumbnailUrl,
  embed,
  sharedByUser,
  sharedAt,
  shareNote,
  footer,
  bare = false,
  initialRead = false,
}: NewsItemCardProps) {
  const pathname = usePathname()
  const currentSearchParams = useSearchParams()
  const { isAuthenticated } = useAuth()
  const { read, setRead } = useReadBookmark('rss_feed_item', item.id, initialRead)

  const preview = selectEmbedPreview(embed, {
    title: item.data.title,
    description: item.data.description,
    thumbnailUrl,
    sourceUrl: item.url.url,
  })
  const authoredTitle = preview.title ? decodeHtmlEntities(preview.title) : null
  const excerpt = preview.description
  const renderedThumbnailUrl = preview.thumbnailUrl
  const videoPlatform = preview.platform ?? embed?.video_platform ?? item.data.video_platform
  const audio = selectEmbedAudio(embed, { media_type: item.media_type })

  const contentLanguage = getEffectiveContentLanguage({
    detectedLanguage: item.lingua_rs_detected_language,
  })

  const modalSearchParams = new URLSearchParams(currentSearchParams?.toString() ?? '')
  modalSearchParams.set(RSS_ITEM_PARAM, item.id)
  const modalHref = `${pathname}?${modalSearchParams.toString()}`

  const readAction = (
    <MarkUnreadButton
      read={read}
      onClear={() => setRead(false)}
    />
  )
  const footerContent = typeof footer === 'function' ? footer(modalHref, readAction) : footer
  const outboundUrl = isExternalHref(item.url.url)
    ? appendUtm(item.url.url, OUTBOUND_UTM)
    : item.url.url

  const inner = (
    <>
      <NewsItemCardHeader
        item={item}
        badge={badge}
        sharedByUser={sharedByUser}
        sharedAt={sharedAt}
        shareNote={shareNote}
        isAuthenticated={isAuthenticated}
        outboundUrl={outboundUrl}
        authoredTitle={authoredTitle}
        onOpen={() => setRead(true)}
      />
      <NewsItemCardMedia
        item={item}
        view={view}
        embed={embed}
        audio={audio}
        previewTitle={preview.title}
        excerpt={excerpt}
        videoPlatform={videoPlatform}
        renderedThumbnailUrl={renderedThumbnailUrl}
        modalHref={modalHref}
        contentLanguage={contentLanguage}
        outboundUrl={outboundUrl}
      />
      {footerContent !== undefined && (
        <CardContent className='pt-0 pb-2'>{footerContent}</CardContent>
      )}
      {read && typeof footer !== 'function' && (
        <CardContent className='pt-0 pb-2'>{readAction}</CardContent>
      )}
    </>
  )

  const Root = (bare ? 'article' : Card) as ElementType
  return (
    <Root
      tabIndex={-1}
      data-read-focus=''
      data-pw='news-item-card'
      data-rss-item-id={item.id}
      data-shortcut-row=''
      data-read={read || undefined}
      className={read ? 'relative bg-muted/30' : 'relative'}
    >
      {inner}
    </Root>
  )
}
