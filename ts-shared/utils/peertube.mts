export const peerTubeOrigins = ['https://video.blender.org']

// PeerTube supports both base58 short IDs and full UUIDs.
const videoId = /^(?:[1-9A-HJ-NP-Za-km-z]{22}|[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})$/u

export function peerTubePlayerUrl(origin: string, id: string): string | null {
  if (!peerTubeOrigins.includes(origin) || !videoId.test(id)) return null
  return `${origin}/videos/embed/${id}?p2p=0`
}
