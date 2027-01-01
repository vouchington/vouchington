const YOUTUBE_CHANNEL_HOSTNAMES = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com'])

const YOUTUBE_CHANNEL_TAB_SEGMENTS = new Set([
  'featured',
  'videos',
  'shorts',
  'streams',
  'live',
  'podcasts',
  'playlists',
  'releases',
  'community',
  'posts',
  'about',
  'courses',
  'store',
])

const YOUTUBE_CHANNEL_ID_PATTERN = /^UC[A-Za-z0-9_-]{1,64}$/

function parseYouTubeChannelPathSegments(url: string): string[] | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
  if (parsed.port !== '') return null
  const hostname = parsed.hostname.toLowerCase().replace(/(?<!\.)\.+$/, '')
  if (!YOUTUBE_CHANNEL_HOSTNAMES.has(hostname)) return null
  return parsed.pathname.split('/').filter(Boolean)
}

/**
 * Resolves a YouTube `/channel/UC...` URL directly to its Atom feed URL without fetching HTML.
 */
export function resolveDirectYouTubeChannelFeedUrl(url: string): string | null {
  const segments = parseYouTubeChannelPathSegments(url)
  if (!segments) return null
  const [prefix, channelId, tab, ...rest] = segments
  if (prefix !== 'channel' || !channelId || rest.length > 0) return null
  if (!YOUTUBE_CHANNEL_ID_PATTERN.test(channelId)) return null
  if (tab !== undefined && !YOUTUBE_CHANNEL_TAB_SEGMENTS.has(tab.toLowerCase())) return null
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`
}

/**
 * Returns true for YouTube channel pages whose RSS `<link>` must be discovered from HTML
 * (`/@handle`, `/c/name`, `/user/name`, with an optional single channel tab segment).
 */
export function isYouTubeChannelPageUrl(url: string): boolean {
  const segments = parseYouTubeChannelPathSegments(url)
  if (!segments || segments.length === 0) return false
  const [first, second, third, ...rest] = segments
  if (first.startsWith('@') && first.length > 1) {
    if (second === undefined) return true
    return third === undefined && YOUTUBE_CHANNEL_TAB_SEGMENTS.has(second.toLowerCase())
  }
  if ((first === 'c' || first === 'user') && Boolean(second) && rest.length === 0) {
    if (third === undefined) return true
    return YOUTUBE_CHANNEL_TAB_SEGMENTS.has(third.toLowerCase())
  }
  return false
}

/** Returns the channel id of a YouTube channel Atom feed URL, or null for any other URL. */
export function getYouTubeFeedChannelId(feedUrl: string): string | null {
  const segments = parseYouTubeChannelPathSegments(feedUrl)
  if (segments?.join('/') !== 'feeds/videos.xml') return null
  const channelId = new URL(feedUrl).searchParams.get('channel_id')
  return channelId && YOUTUBE_CHANNEL_ID_PATTERN.test(channelId) ? channelId : null
}
