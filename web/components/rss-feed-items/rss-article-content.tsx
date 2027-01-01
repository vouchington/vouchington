import type { NumberFormatLocale } from '@ts-shared/utils/format'
import {
  getContentLanguageDir,
  getEffectiveContentLanguage,
} from '@ts-shared/languages/content-languages'
import { Card, CardContent } from '@/components/ui/card'
import { MARKDOWN_CONTENT_FEATURES_RICH } from '@/components/shared/markdown-content-features'
import { MarkdownContent } from '@/components/shared/markdown-content'
import { PodcastEpisodePlayer } from '@/components/feed/podcast-episode-player'
import { VideoEmbed } from '@/components/feed/video-embed'
import { YoutubeRssMetadataRow } from '@/components/news/youtube-rss-metadata-row'
import type { RssFeedItem } from '@/types/rss-feed-items'
import type { UrlEmbed } from '@/types/api-responses/posts-topics-and-feeds'
import type { useTranslations } from '@/lib/i18n/use-translations'
import {
  selectAuthorizedPlayerUrl,
  selectEmbedAudio,
  selectEmbedPreview,
} from '@/lib/embeds/embed-preview'
import { topicHref } from '@/lib/links/entity-href'
import { NearViewportMedia } from './near-viewport-media'

export function RssArticleContent({
  item,
  embed,
  thumbnailUrl,
  contentHtml,
  t,
  uiLocale,
  deferMedia = false,
  bare = false,
}: {
  item: RssFeedItem
  embed?: UrlEmbed
  thumbnailUrl?: string
  contentHtml?: string | null
  t: ReturnType<typeof useTranslations>
  uiLocale: NumberFormatLocale
  deferMedia?: boolean
  /** Renders the body without its own card, for a caller that already is one. */
  bare?: boolean
}) {
  const preview = selectEmbedPreview(embed, {
    title: item.data.title,
    description: item.data.description,
    thumbnailUrl,
    sourceUrl: item.url.url,
  })
  const contentLanguage = getEffectiveContentLanguage({
    detectedLanguage: item.lingua_rs_detected_language,
  })
  const audio = selectEmbedAudio(embed, { media_type: item.media_type })
  const hasMedia =
    audio.mediaType === 'video' || (audio.mediaType === 'audio' && !!audio.enclosureUrl)
  const media = hasMedia ? (
    <>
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
          target={{ kind: 'rss_feed_item', id: item.id }}
          mp4Url={embed?.mp4_url}
          platform={preview.platform ?? embed?.video_platform}
          playerUrl={selectAuthorizedPlayerUrl(embed, item.data.player_url)}
          thumbnailUrl={preview.thumbnailUrl ?? undefined}
          title={preview.title ?? undefined}
          itemUrl={item.url.url}
        />
      )}
    </>
  ) : null
  const body = (
    <>
      {contentHtml ? (
        <MarkdownContent
          html={contentHtml}
          className='prose prose-sm max-w-none [overflow-wrap:anywhere] dark:prose-invert prose-img:max-w-full prose-pre:max-w-full prose-pre:overflow-x-auto'
          features={MARKDOWN_CONTENT_FEATURES_RICH}
          lazyImages={deferMedia}
          lang={contentLanguage}
        />
      ) : preview.description ? (
        <p
          className='whitespace-pre-line break-words text-sm text-muted-foreground'
          lang={contentLanguage ?? ''}
          dir={getContentLanguageDir(contentLanguage)}
        >
          {preview.description}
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
    </>
  )
  return (
    <>
      {deferMedia && media ? (
        <NearViewportMedia video={audio.mediaType === 'video'}>{media}</NearViewportMedia>
      ) : (
        media
      )}
      {bare ? (
        <div className='min-w-0 space-y-4'>{body}</div>
      ) : (
        <Card>
          <CardContent className='min-w-0 space-y-4 px-4 pt-6 sm:px-6'>{body}</CardContent>
        </Card>
      )}
    </>
  )
}
