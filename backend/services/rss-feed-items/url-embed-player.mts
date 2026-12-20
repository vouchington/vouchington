import { videoPlayer } from '@ts-shared/utils/video-player'
import { peerTubePlayerUrl } from '@ts-shared/utils/peertube'
import type { RawEmbedRow } from './raw-embed-row.mts'
export type Player = { url: string; width: number | null; height: number | null }

export function approvedPeerTubeSource(source: string | null) {
  const match = source?.match(/^(https:\/\/[^/]+)\/(?:w|videos\/watch)\/([^/?#]+)(?:[?#].*)?$/u)
  if (!match?.[1] || !match[2]) return null
  const url = peerTubePlayerUrl(match[1], match[2])
  return url ? { url, id: match[2], width: null, height: null } : null
}

export function displayPlayer(
  row: Pick<
    RawEmbedRow,
    'display_player_url' | 'display_player_width' | 'display_player_height' | 'display_provider_key'
  >,
  source: Player | null,
): Player | null {
  if (row.display_provider_key === 'peertube' && !source) return null
  const peerTube = row.display_provider_key === 'peertube' ? source : null
  const player = videoPlayer(row.display_player_url)
  if (!player || (player.platform === 'peertube') !== Boolean(peerTube)) return null
  const url = peerTube
    ? peerTube.url.startsWith(`${new URL(player.url).origin}/`)
      ? peerTube.url
      : null
    : player.url
  if (!url) return null
  return {
    url,
    width: row.display_player_width,
    height: row.display_player_height,
  }
}
