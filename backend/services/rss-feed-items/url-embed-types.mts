import { authorizedPlayerUrl } from '@ts-shared/utils/video-player'
import type { RssFeedItemToUpsert } from './types.mts'
import { approvedPeerTubeSource, displayPlayer, type Player } from './url-embed-player.mts'
import {
  matchEmbedProvider,
  peerTubeProvider,
  vimeoProvider,
  youtubeProvider,
} from '@vouchington/embeds/providers'
import type { ResolvedEmbed } from '@vouchington/embeds'
import type { CrawlerHtmlStructuredObject } from '@voucha/types/entities/crawl'
import { nativeVideoFields, normalizeCrawlAudioUrl, resolveMediaState } from './url-embed-media.mts'
import { buildThumbnailUrl } from './url-embed-thumbnail.mts'
import type { RawEmbedRow } from './raw-embed-row.mts'
export type { RawEmbedRow } from './raw-embed-row.mts'

const VIDEO_PROVIDERS = [youtubeProvider, vimeoProvider, peerTubeProvider] as const
export type UrlEmbed = {
  /** RSS item identity and outbound source URL. */
  rss_feed_item_id: string | null
  source_url: string | null
  /** Content classification, video provider identity, and backend-authorized player. */
  media_type: 'article' | 'audio' | 'video'
  video_id: string | null
  video_platform: string | null
  mp4_url?: string
  player_url: string | null
  player_width: number | null
  player_height: number | null
  /** Media enclosure, duration, and proxied thumbnail. */
  enclosure_url: string | null
  enclosure_type: string | null
  duration_seconds: number | null
  thumbnail_url: string | null
  /** Safe title, description, and publisher selected from embed or social metadata. */
  title: string | null
  description: string | null
  provider_name: string | null
  /** Crawled article markdown from the selected successful embed crawl. */
  markdown: string | null
  /** RSS show identity and topic for source-backed audio episodes. */
  show_id: string | null
  show_title: string | null
  show_topic_slug: string | null
  show_topic_type: string | null
  /** Administrator-only raw crawl metadata and oEmbed provenance. */
  embed_metadata: ResolvedEmbed | null
  meta_tags: CrawlerHtmlStructuredObject | null
  embed_oembed_url: string | null
  embed_oembed_resolved_at: string | null
}
/** Crawl fields are administrator-only; consumers must use public access unless authorized. */
export type UrlEmbedAccess = 'administrator' | 'public'
export function buildEmbed(row: RawEmbedRow, access: UrlEmbedAccess = 'public'): UrlEmbed {
  const crawlAudioUrl = normalizeCrawlAudioUrl(row.crawl_audio_url, row.crawl_source_url)
  const enclosureUrl = row.enclosure_url ?? crawlAudioUrl
  const mediaRow =
    crawlAudioUrl && !row.enclosure_url && row.media_type !== 'audio' && row.media_type !== 'video'
      ? { ...row, enclosure_url: enclosureUrl, media_type: 'audio' }
      : { ...row, enclosure_url: enclosureUrl }
  const providerMatch =
    !row.display_embed_metadata_resolved && row.source_url
      ? matchEmbedProvider(row.source_url, VIDEO_PROVIDERS)
      : null
  const peerTube = approvedPeerTubeSource(row.source_url)
  const crawlPlayer = displayPlayer(row, peerTube)
  const { mediaType, videoId, videoPlatform } = resolveMediaState(
    mediaRow,
    providerMatch,
    Boolean(crawlPlayer),
  )
  const player =
    mediaType === 'video'
      ? (crawlPlayer ??
        (peerTube && !row.display_embed_metadata_resolved ? peerTube : null) ??
        trustedRssPlayer(row.rss_player_url, videoPlatform, videoId) ??
        (row.display_embed_metadata_resolved ? null : trustedPresetPlayer(providerMatch)))
      : null
  const isPeerTube = peerTube && player?.url === peerTube.url
  const thumbnail_url = buildThumbnailUrl(row.thumbnail_urls)
  return {
    rss_feed_item_id: row.rss_feed_item_id,
    source_url: row.source_url,
    media_type: mediaType ?? 'article',
    video_id: isPeerTube ? peerTube.id : videoId,
    video_platform: isPeerTube ? 'peertube' : videoPlatform,
    ...nativeVideoFields(row, mediaType),
    player_url: player?.url ?? null,
    player_width: player?.width ?? null,
    player_height: player?.height ?? null,
    enclosure_url: enclosureUrl,
    enclosure_type: row.enclosure_type,
    duration_seconds: row.duration_seconds,
    thumbnail_url,
    title: row.title,
    description: row.description,
    provider_name: row.provider_name,
    markdown: access === 'administrator' ? row.markdown : null,
    show_id: row.show_id,
    show_title: row.show_title,
    show_topic_slug: row.show_topic_slug,
    show_topic_type: row.show_topic_type,
    embed_metadata: access === 'administrator' ? row.embed_metadata : null,
    meta_tags: access === 'administrator' ? row.meta_tags : null,
    embed_oembed_url: access === 'administrator' ? row.embed_oembed_url : null,
    embed_oembed_resolved_at:
      access === 'administrator' ? (row.embed_oembed_resolved_at?.toISOString() ?? null) : null,
  }
}

function trustedRssPlayer(
  playerUrl: string | null,
  videoPlatform: string | null,
  videoId: string | null,
): Player | null {
  if (!videoId) return null
  const providerUrl =
    videoPlatform === 'youtube'
      ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
      : videoPlatform === 'vimeo'
        ? `https://vimeo.com/${encodeURIComponent(videoId)}`
        : null
  const expectedPlayer = providerUrl
    ? trustedPresetPlayer(matchEmbedProvider(providerUrl, VIDEO_PROVIDERS))
    : null
  if (!playerUrl) return expectedPlayer
  return expectedPlayer?.url === playerUrl ? expectedPlayer : null
}

function trustedPresetPlayer(providerMatch: ReturnType<typeof matchEmbedProvider>): Player | null {
  if (!providerMatch?.match.playerUrl) return null
  if (providerMatch.provider.key !== 'youtube' && providerMatch.provider.key !== 'vimeo')
    return null
  const url = authorizedPlayerUrl(
    providerMatch.provider.key,
    providerMatch.match.playerUrl.toString(),
  )
  return url ? { url, width: null, height: null } : null
}

/** A resolved oEmbed can withdraw a URL preset, but never an approved enclosure or RSS player. */
export function rssPlayback(item: RssFeedItemToUpsert, source: string | undefined) {
  if (item.media_type !== 'video') return null
  const native = nativeVideoFields(
    {
      enclosure_type: item.enclosure_type?.trim() ?? null,
      enclosure_url: item.enclosure_url ?? null,
    },
    'video',
  )
  const rss = trustedRssPlayer(
    item.player_url?.trim() || null,
    item.video_platform ?? null,
    item.video_id ?? null,
  )
  if (native.mp4_url || rss) return 'direct'
  if (!source) return null
  if (approvedPeerTubeSource(source)) return 'peertube'
  return trustedPresetPlayer(matchEmbedProvider(source, VIDEO_PROVIDERS)) ? 'preset' : null
}
