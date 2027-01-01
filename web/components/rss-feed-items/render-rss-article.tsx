import type { ReactNode } from 'react'
import type { RssFeedItemResponseBody } from '@/types/api-responses'
import type { useTranslations } from '@/lib/i18n/use-translations'
import type { NumberFormatLocale } from '@ts-shared/utils/format'
import { OpenedNewsArticle } from '@/components/news/opened-news-article'
import { RssFeedItemModalShell } from './rss-feed-item-modal-shell'
import { RssArticleContent } from './rss-article-content'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import { RssFeedItemViewTracker } from './rss-feed-item-view-tracker'
import { OpenedReadBookmark } from '@/components/shared/read-bookmark'

import { projectNewsArticle } from '@/components/news/news-history'
import { NewsItemActions } from '@/components/news/news-item-actions'
import { NewsItemHeader } from '@/components/news/news-item-header'
import type { Post } from '@/types/posts'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { HackerNewsReferencesMenu } from '@/components/hacker-news/hacker-news-references-menu'
import { getEffectiveContentLanguage } from '@ts-shared/languages/content-languages'
import { selectEmbedPreview } from '@/lib/embeds/embed-preview'
const EMPTY_RELATED_POSTS: Post[] = []
export function renderRssArticle({
  response,
  closeUrl,
  communityDiscussionTarget,
  t,
  uiLocale,
  followContext,
}: {
  response: RssFeedItemResponseBody
  closeUrl: string
  communityDiscussionTarget?: NewsCommunityDiscussionTarget
  t: ReturnType<typeof useTranslations>
  uiLocale: NumberFormatLocale
  followContext: ReactNode
}) {
  const item = response.rss_feed_item
  const embed = response.rss_feed_item_embeds?.[item.id]
  const preview = selectEmbedPreview(embed, {
    title: item.data.title,
    description: item.data.description,
    thumbnailUrl: response.rss_feed_item_thumbnail_url?.[item.id],
    sourceUrl: item.url.url,
  })
  const viewerBookmarks = response.bookmarks?.[item.id]
  const contentLanguage = getEffectiveContentLanguage({
    detectedLanguage: item.lingua_rs_detected_language,
  })
  const rawTitle = preview.title ?? item.data.title ?? null
  const authoredTitle = rawTitle ? decodeHtmlEntities(rawTitle) : null
  return (
    <RssFeedItemModalShell
      closeUrl={closeUrl}
      previousUrl={null}
      nextUrl={null}
      currentItemId={item.id}
      detectedLanguage={contentLanguage ?? null}
      title={authoredTitle}
      titleFallback={t('extracted.rssFeedItems.rssFeedItemModal.untitledRssItem_c750dc33')}
      titleUrl={item.url.url}
      actions={
        <NewsItemActions
          item={item}
          election={response.rss_feed_item_election}
          electionVote={response.election_vote}
          relatedPosts={EMPTY_RELATED_POSTS}
          communityDiscussionTarget={communityDiscussionTarget}
          communityDiscussionUrls={[{ id: item.url.id, url: item.url.url }]}
          viewerBookmarks={viewerBookmarks}
          variant='modal-footer'
          readAction={
            <OpenedReadBookmark
              key={item.id}
              type='rss_feed_item'
              id={item.id}
              initialRead={viewerBookmarks?.read === true}
            />
          }
        />
      }
    >
      <div className='min-w-0 space-y-4'>
        <NewsItemHeader
          item={item}
          trailing={
            <HackerNewsReferencesMenu
              itemId={item.id}
              references={response.rss_feed_item_hacker_news_references?.[item.id]}
            />
          }
        />
        <RssArticleContent
          item={item}
          embed={embed}
          thumbnailUrl={response.rss_feed_item_thumbnail_url?.[item.id]}
          contentHtml={response.content_html}
          t={t}
          uiLocale={uiLocale}
        />
        {followContext}
      </div>
      {item.media_type === 'article' && <OpenedNewsArticle article={projectNewsArticle(item)} />}
      <RssFeedItemViewTracker
        key={item.id}
        itemId={item.id}
      />
    </RssFeedItemModalShell>
  )
}
