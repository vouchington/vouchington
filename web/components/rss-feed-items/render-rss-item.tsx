import { OpenedNewsArticle } from '@/components/news/opened-news-article'
import { SessionSuspense } from '@/components/shared/session-suspense'
import { Card, CardContent } from '@/components/ui/card'
import { RssFeedItemModalShell } from './rss-feed-item-modal-shell'
import { MARKDOWN_CONTENT_FEATURES_RICH } from '@/components/shared/markdown-content-features'
import { MarkdownContent } from '@/components/shared/markdown-content'
import { getRssFeedItem } from '@/lib/api/server'
import { parseRssItemId } from '@/lib/rss-item-modal'
import { PodcastEpisodePlayer } from '@/components/feed/podcast-episode-player'
import { VideoEmbed } from '@/components/feed/video-embed'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import RssFeedItemFollowContext from './rss-feed-item-follow-context'
import { RssFeedItemViewTracker } from './rss-feed-item-view-tracker'

import { projectNewsArticle } from '@/components/news/news-history'
import { NewsItemActions } from '@/components/news/news-item-actions'
import { NewsItemHeader } from '@/components/news/news-item-header'
import { YoutubeRssMetadataRow } from '@/components/news/youtube-rss-metadata-row'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import type { Post } from '@/types/posts'
import type { NewsCommunityDiscussionTarget } from '@/components/news/community-discussion-types'
import { stripHtmlTags } from '@/lib/utils/strip-html-tags'
import { topicHref } from '@/lib/links/entity-href'
import { getTranslations } from '@/lib/i18n/get-translations'
import { HackerNewsReferencesMenu } from '@/components/hacker-news/hacker-news-references-menu'
import {
  getContentLanguageDir,
  getEffectiveContentLanguage,
} from '@ts-shared/languages/content-languages'
import {
  selectAuthorizedPlayerUrl,
  selectEmbedAudio,
  selectEmbedPreview,
} from '@/lib/embeds/embed-preview'
const EMPTY_RELATED_POSTS: Post[] = []
export async function renderItem(
  id: string,
  closeUrl: string,
  communityDiscussionTarget?: NewsCommunityDiscussionTarget,
) {
  const parsedItem = parseRssItemId(id)
  if (!parsedItem) return null
  const [t, response] = await Promise.all([getTranslations(), getRssFeedItem(parsedItem.id)])
  if (!response) return null
  const uiLocale = await getResolvedUiLocale()
  const item = response.rss_feed_item
  const embed = response.rss_feed_item_embeds?.[item.id]
  const preview = selectEmbedPreview(embed, {
    title: item.data.title,
    description: item.data.description ?? item.data.summary,
    thumbnailUrl: response.rss_feed_item_thumbnail_url?.[item.id],
    sourceUrl: item.url.url,
  })
  const contentHtml = response.content_html ?? null
  // Plain-text fallback when sanitized HTML is unavailable
  const textFallback = !contentHtml
    ? firstNonBlankTextFallback(
        preview.description ?? undefined,
        item.data['content:encodedSnippet'],
        item.data.contentSnippet,
        item.data.summary,
        item.data.description,
        item.data['media:description'],
      )
    : null
  const viewerBookmarks = response.bookmarks?.[item.id]
  const contentLanguage = getEffectiveContentLanguage({
    detectedLanguage: item.lingua_rs_detected_language,
  })
  const rawTitle = preview.title ?? item.data.title ?? null
  const authoredTitle = rawTitle ? decodeHtmlEntities(rawTitle) : null
  const audio = selectEmbedAudio(embed, item.data)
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
        />
      }
    >
      <div className='min-w-0 space-y-4'>
        <NewsItemHeader
          item={item}
          trailing={
            <HackerNewsReferencesMenu
              references={response.rss_feed_item_hacker_news_references?.[item.id]}
            />
          }
        />
        {audio.mediaType === 'audio' && audio.enclosureUrl && (
          <PodcastEpisodePlayer
            episode={{
              episodeId: item.id,
              enclosureUrl: audio.enclosureUrl,
              enclosureType: audio.enclosureType,
              durationSeconds: audio.durationSeconds,
              title: preview.title ?? '',
              showId: item.rss_feed.id,
              showTitle: item.rss_feed.title,
              coverArtUrl:
                preview.thumbnailUrl ?? item.rss_feed.podcast_show?.cover_art_url ?? undefined,
              showHref: topicHref(item.rss_feed.topic, 'latest'),
            }}
          />
        )}
        {audio.mediaType === 'video' && (
          <VideoEmbed
            mp4Url={embed?.mp4_url}
            platform={preview.platform ?? embed?.video_platform}
            playerUrl={selectAuthorizedPlayerUrl(embed, item.data.player_url)}
            thumbnailUrl={preview.thumbnailUrl ?? undefined}
            title={preview.title ?? undefined}
            itemUrl={item.url.url}
          />
        )}
        <Card>
          <CardContent className='min-w-0 space-y-4 px-4 pt-6 sm:px-6'>
            {contentHtml ? (
              <MarkdownContent
                html={contentHtml}
                className='prose prose-sm max-w-none [overflow-wrap:anywhere] dark:prose-invert prose-img:max-w-full prose-pre:max-w-full prose-pre:overflow-x-auto'
                features={MARKDOWN_CONTENT_FEATURES_RICH}
                lang={contentLanguage}
              />
            ) : textFallback ? (
              <p
                className='whitespace-pre-line break-words text-sm text-muted-foreground'
                lang={contentLanguage ?? ''}
                dir={getContentLanguageDir(contentLanguage)}
              >
                {textFallback}
              </p>
            ) : (
              <p className='text-sm text-muted-foreground'>
                {t('extracted.rssFeedItems.rssFeedItemModal.noArticleSummaryAvailable_b043093e')}
              </p>
            )}
            <YoutubeRssMetadataRow
              item={item}
              uiLocale={uiLocale}
              t={t}
            />
          </CardContent>
        </Card>
        <SessionSuspense>
          <RssFeedItemFollowContext id={item.id} />
        </SessionSuspense>
      </div>
      {item.media_type === 'article' && <OpenedNewsArticle article={projectNewsArticle(item)} />}
      <RssFeedItemViewTracker
        key={item.id}
        itemId={item.id}
      />
    </RssFeedItemModalShell>
  )
}
function firstNonBlankTextFallback(...fields: Array<string | undefined>): string | null {
  return (
    fields
      .map(field => decodeHtmlEntities(field || ''))
      .find(field => stripHtmlTags(field).trim()) ?? null
  )
}
