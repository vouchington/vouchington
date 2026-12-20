import { videoPlayer } from '@ts-shared/utils/video-player'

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
