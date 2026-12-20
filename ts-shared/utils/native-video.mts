// TWiT's CDN redirects the promo to CacheFly. Both hops must support range playback.
export const nativeVideoOrigins = ['https://cdn.twit.tv', 'https://twit.cachefly.net']
export const nativeVideoPath = '/native-video.html'

export function approvedMp4(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return undefined
  }
  if (!nativeVideoOrigins.some(origin => url.startsWith(`${origin}/`))) return undefined
  if (parsed.href !== url || !parsed.pathname.endsWith('.mp4')) return undefined
  return url
}
