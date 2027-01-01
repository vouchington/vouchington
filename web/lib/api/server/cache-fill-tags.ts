import type { NextRequest, NextResponse } from 'next/server'
import { userTag } from '@ts-shared/cache/cache-tags'
import { POST_PAGE_SEGMENTS } from '@ts-shared/utils/post-paths'
import { decodeCacheTagPathSegment } from '@vouchington/utils/cache-tags'
import { LANDING_PAGE_HANDLE_RE } from '@/lib/utils/path'
import { getPostAuthorCacheTag } from './proxy'

const POST_DETAIL_SEGMENTS: ReadonlySet<string> = new Set([
  ...Object.values(POST_PAGE_SEGMENTS),
  // A topic recommendation has no post page segment in the shared map.
  'topic-recommendations',
])

/** The user whose profile or landing page this path shows, at any depth. */
function getPageUser(pathname: string, segments: string[]): string | null {
  const handle = pathname.match(LANDING_PAGE_HANDLE_RE)?.[1]
  if (handle) return handle
  const [family, idOrUsername] = segments
  return (family === 'user' || family === 'landing') && idOrUsername ? idOrUsername : null
}

/**
 * Names the user a shared page shows in `Cache-Tag`, so deleting that account purges the page.
 * The Worker keeps the header; it does not know what a page contains.
 */
export async function tagCacheFill(
  response: NextResponse,
  request: NextRequest,
  backendUrl: string,
  forwardedIpHeaders: Record<string, string>,
): Promise<'missing-post' | undefined> {
  if (request.method !== 'GET' || request.headers.get('x-voucha-request-kind') !== 'cache-fill') {
    return
  }
  const { pathname } = request.nextUrl
  const segments = pathname.split('/').filter(Boolean).map(decodeCacheTagPathSegment)
  const pageUser = getPageUser(pathname, segments)
  if (pageUser) {
    response.headers.set('Cache-Tag', userTag(pageUser))
    return
  }
  if (segments.length !== 2 || !POST_DETAIL_SEGMENTS.has(segments[0]!)) return

  const dependency = await getPostAuthorCacheTag(backendUrl, segments[1]!, forwardedIpHeaders)
  if (dependency.ok) {
    if (dependency.tag) response.headers.set('Cache-Tag', dependency.tag)
  } else if (dependency.missing && segments[0] !== 'topic-recommendations') {
    return 'missing-post'
  } else {
    // The Worker rejects unknown Vary tokens, so a failed dependency lookup cannot
    // leave an untagged HTML page in its shared cache while the page still renders.
    response.headers.set('Vary', '*')
  }
  return undefined
}
