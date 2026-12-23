import { buildAbsoluteUrl } from '@/lib/seo/constants'

// Bluesky counts a post's length in graphemes, so an emoji is one.
const BLUESKY_POST_MAX_GRAPHEMES = 300
const graphemeSegmenter = new Intl.Segmenter()

/** The DID never changes. The handle can, and someone else can take the old one. */
export function blueskyProfileUrl(did: string): string {
  return `https://bsky.app/profile/${did}`
}

/** Opens Bluesky's composer with the post's title and link. The person edits and sends it there. */
export function blueskyComposeUrl(title: string, pathname: string): string {
  const url = buildAbsoluteUrl(pathname)
  const shortTitle = truncate(title, BLUESKY_POST_MAX_GRAPHEMES - url.length - 2)
  const text = shortTitle ? `${shortTitle}\n\n${url}` : url
  return `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`
}

function truncate(text: string, max: number): string {
  const graphemes = Array.from(graphemeSegmenter.segment(text), ({ segment }) => segment)
  if (graphemes.length <= max) return text
  return `${graphemes
    .slice(0, Math.max(max - 1, 0))
    .join('')
    .trimEnd()}…`
}
