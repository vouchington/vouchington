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
  const url = authorizedCrawlPlayerUrl(row.display_player_url, peerTube)
  if (!url) return null
  return {
    url,
    width: row.display_player_width,
    height: row.display_player_height,
  }
}
function authorizedCrawlPlayerUrl(
  playerUrl: string | null,
  peerTube: Player | null,
): string | null {
  if (!playerUrl) return null
  try {
    const url = new URL(playerUrl)
    const authority = /^https:\/\/([^/?#]+)/.exec(playerUrl)?.[1]
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      authority !== url.hostname
    ) {
      return null
    }
    if (peerTube) {
      const id = /^\/videos\/embed\/([^/]+)$/u.exec(url.pathname)?.[1]
      return id && peerTube.url.startsWith(`${url.origin}/`) && peerTubePlayerUrl(url.origin, id)
        ? peerTube.url
        : null
    }
    if (
      (url.hostname === 'www.youtube-nocookie.com' && url.pathname.startsWith('/embed/')) ||
      (url.hostname === 'player.vimeo.com' && url.pathname.startsWith('/video/'))
    ) {
      return url.toString()
    }
  } catch {
    return null
  }
  return null
}
