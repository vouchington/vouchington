import { peerTubePlayerUrl } from './peertube.mts'

/** Recognize only reviewed iframe endpoints. PeerTube parameters are rebuilt from the watch URL. */
export function videoPlayer(value: string | null | undefined) {
  if (!value) return null
  try {
    const url = new URL(value)
    const authority = /^https:\/\/([^/?#]+)/.exec(value)?.[1]
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      authority !== url.hostname
    )
      return null
    if (url.hostname === 'www.youtube-nocookie.com' && url.pathname.startsWith('/embed/'))
      return { platform: 'youtube', url: url.href }
    if (url.hostname === 'player.vimeo.com' && url.pathname.startsWith('/video/'))
      return { platform: 'vimeo', url: url.href }
    const id = /^\/videos\/embed\/([^/]+)$/u.exec(url.pathname)?.[1]
    const player = id && peerTubePlayerUrl(url.origin, id)
    return player ? { platform: 'peertube', url: player } : null
  } catch {
    return null
  }
}

export function authorizedPlayerUrl(
  platform: string | null | undefined,
  value: string | null | undefined,
) {
  const player = videoPlayer(value)
  if (!player || player.platform !== platform) return undefined
  if (platform === 'peertube' && player.url !== value) return undefined
  return player.url
}

/** PeerTube also requires an approved watch URL on the individual RSS item. */
export function crawlPlayback(metadata: unknown) {
  if (!metadata || typeof metadata !== 'object' || !('player' in metadata)) return null
  const { player } = metadata
  if (!player || typeof player !== 'object' || !('url' in player) || typeof player.url !== 'string')
    return null
  const approved = videoPlayer(player.url.trim())
  if (!approved) return null
  const provider = 'provider' in metadata && metadata.provider
  const peerTube = Boolean(
    provider && typeof provider === 'object' && 'key' in provider && provider.key === 'peertube',
  )
  if (peerTube !== (approved.platform === 'peertube')) return null
  return peerTube ? 'peertube' : 'direct'
}
