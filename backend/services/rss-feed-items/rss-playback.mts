import { authorizedPlayerUrl } from '@ts-shared/utils/video-player'
import type { RssFeedItemToUpsert } from './types.mts'
import { approvedPeerTubeSource, type Player } from './url-embed-player.mts'
import { nativeVideoFields } from './url-embed-media.mts'
import {
  matchEmbedProvider,
  peerTubeProvider,
  vimeoProvider,
  youtubeProvider,
} from '@vouchington/embeds/providers'

export const VIDEO_PROVIDERS = [youtubeProvider, vimeoProvider, peerTubeProvider] as const

export function trustedRssPlayer(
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

export function trustedPresetPlayer(
  providerMatch: ReturnType<typeof matchEmbedProvider>,
): Player | null {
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
