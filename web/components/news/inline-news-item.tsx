'use client'

import { useCallback } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { NewsItemCardHeader } from '@/components/feed/news-item-card-header'
import { MarkUnreadButton } from '@/components/shared/read-bookmark'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'
import { RssArticleContent } from '@/components/rss-feed-items/rss-article-content'
import { appendUtm, isExternalHref, OUTBOUND_UTM } from '@/lib/url/utm'
import { selectEmbedPreview } from '@/lib/embeds/embed-preview'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import type { MediaListing } from '@/lib/view-models/media-listing'
import type { NewsCommunityDiscussionTarget } from './community-discussion-types'
import { NewsItemActions } from './news-item-actions'
import { InlineStorySources } from './inline-story-sources'

export function InlineNewsItem({
  hiddenItemIds,
  page,
  result,
  marked,
  observeEnd,
  communityDiscussionTarget,
}: {
  hiddenItemIds?: ReadonlySet<string>
  page: MediaListing
  result: MediaListing['results'][number]
  marked: boolean
  observeEnd: (id: string, element: Element) => () => void
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
}) {
  const id = result.entity_id ?? result.id
  const item = page.rss_feed_items[id]!
  const bookmarks = page.bookmarks?.[id]
  const { read, setRead, isAuthenticated, manuallyUnread } = useReadBookmark(
    'rss_feed_item',
    id,
    marked || bookmarks?.read === true,
  )
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const embed = page.rss_feed_item_embeds?.[id]
  const thumbnailUrl = page.rss_feed_item_thumbnail_url?.[id]
  const preview = selectEmbedPreview(embed, {
    title: item.data.title,
    description: item.data.description,
    thumbnailUrl,
    sourceUrl: item.url.url,
  })
  const title = preview.title ? decodeHtmlEntities(preview.title) : null
  const href = isExternalHref(item.url.url) ? appendUtm(item.url.url, OUTBOUND_UTM) : item.url.url
  const relatedPosts = (page.related_posts_by_url_id?.[item.url.id] ?? []).flatMap(postId => {
    const post = page.posts?.[postId]
    return post ? [post] : []
  })
  const endRef = useCallback(
    (target: HTMLDivElement | null) => {
      return target && isAuthenticated && !read && !manuallyUnread
        ? observeEnd(id, target)
        : undefined
    },
    [id, isAuthenticated, observeEnd, read, manuallyUnread],
  )

  return (
    <article
      data-pw='inline-news-item'
      data-rss-item-id={id}
      data-shortcut-row=''
      data-read={read || undefined}
    >
      <Card className={read ? 'relative bg-muted/30' : 'relative'}>
        <NewsItemCardHeader
          item={item}
          sharedByUser={result.shared_by_id ? page.users?.[result.shared_by_id] : undefined}
          sharedAt={result.shared_at}
          shareNote={result.note}
          isAuthenticated={isAuthenticated}
          outboundUrl={href}
          authoredTitle={title}
          onOpen={() => setRead(true)}
          inline
        />
        <CardContent className='space-y-4'>
          <RssArticleContent
            item={item}
            embed={embed}
            thumbnailUrl={thumbnailUrl}
            contentHtml={page.rss_feed_item_content_html?.[id]}
            t={t}
            uiLocale={uiLocale}
            deferMedia
            bare
          />
          <InlineStorySources
            key={result.story_id ?? id}
            storyId={result.story_id}
            primaryItemId={id}
            hiddenItemIds={hiddenItemIds}
            preview={
              result.story_id && result.delivery_type !== 'share'
                ? page.story_member_pages?.[result.story_id]
                : undefined
            }
            initialItems={page.rss_feed_items}
            initialBookmarks={page.bookmarks}
          />
          <NewsItemActions
            item={item}
            election={page.rss_feed_item_elections[id]}
            electionVote={page.election_votes?.[id]}
            relatedPosts={relatedPosts}
            viewerBookmarks={bookmarks}
            communityDiscussionTarget={communityDiscussionTarget}
            communityDiscussionUrls={[{ id: item.url.id, url: item.url.url }]}
            readAction={
              <MarkUnreadButton
                read={read}
                onClear={() => setRead(false)}
              />
            }
          />
        </CardContent>
      </Card>
      <div
        ref={endRef}
        className='h-px'
        aria-hidden
      />
    </article>
  )
}
