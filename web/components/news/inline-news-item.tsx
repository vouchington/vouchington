'use client'

import { useCallback } from 'react'
import Link from 'next/link'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { MarkUnreadButton } from '@/components/shared/read-bookmark'
import { useReadBookmark } from '@/components/shared/use-read-bookmark'
import { SharedByline } from '@/components/shared/shared-byline'
import { RssArticleContent } from '@/components/rss-feed-items/rss-article-content'
import { RssFeedItemTitle } from '@/components/rss-feed-items/rss-feed-item-title'
import { articleLink } from '@/lib/api/client/reader-click'
import { appendUtm, isExternalHref, OUTBOUND_UTM } from '@/lib/url/utm'
import { selectEmbedPreview } from '@/lib/embeds/embed-preview'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import type { MediaListing } from '@/lib/view-models/media-listing'
import type { NewsCommunityDiscussionTarget } from './community-discussion-types'
import { NewsItemActions } from './news-item-actions'
import { NewsItemHeader } from './news-item-header'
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
      <Card className={read ? 'bg-muted/30' : undefined}>
        <CardHeader>
          {result.shared_by_id && (
            <SharedByline
              sharedByUser={page.users?.[result.shared_by_id]}
              sharedAt={result.shared_at}
              shareNote={result.note}
            />
          )}
          <h2 className='text-xl font-semibold leading-tight'>
            <Link
              href={href}
              {...articleLink(id)}
              onClick={() => setRead(true)}
              className='hover:underline'
              rel='nofollow noopener noreferrer'
              target='_blank'
              prefetch={false}
              data-shortcut-item=''
            >
              <RssFeedItemTitle
                title={title}
                detectedLanguage={item.lingua_rs_detected_language}
                fallback={t('shared.sourceKind.untitled')}
              />
            </Link>
          </h2>
          <NewsItemHeader item={item} />
        </CardHeader>
        <CardContent className='space-y-4'>
          <RssArticleContent
            item={item}
            embed={embed}
            thumbnailUrl={thumbnailUrl}
            contentHtml={page.rss_feed_item_content_html?.[id]}
            t={t}
            uiLocale={uiLocale}
            deferMedia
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
            variant='modal-footer'
          />
          <MarkUnreadButton
            read={read}
            onClear={() => setRead(false)}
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
