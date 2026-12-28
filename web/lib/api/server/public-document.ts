import { TOPIC_TYPE_SLUGS } from '@ts-shared/cache/cache-tags'
import { LANDING_PATHS } from '@ts-shared/route-classification'
import { LANDING_PAGE_HANDLE_RE } from '@/lib/utils/path'
import type { NextRequest } from 'next/server'

// Opt in only pages with public projections. Mixed post lists can embed
// independently hidden experience series. Search indexing is unrelated.
const publicPages = new Set([
  '/',
  ...LANDING_PATHS,
  '/articles',
  '/blog',
  '/cards',
  '/channels',
  '/communities',
  '/discussions',
  '/domains',
  '/domains/compare',
  '/fediverse',
  '/links',
  '/news',
  '/news-sources',
  '/plans',
  '/podcast-episodes',
  '/podcasts',
  '/referral-programs',
  '/reviews',
  '/rewards-program-statuses',
  '/rewards-programs',
  '/sources',
  '/spending-categories',
  '/stories',
  '/topics',
  '/videos',
  '/web-search',
])

// Only the Worker supplies cache-fill, after discarding credentials. The
// marker distinguishes a public render from other dynamic Next responses.
export function isPublicDocumentFill(request: NextRequest): boolean {
  if (
    request.method !== 'GET' ||
    request.headers.get('x-voucha-request-kind') !== 'cache-fill' ||
    request.headers.has('cookie') ||
    request.headers.has('authorization') ||
    request.headers.has('rsc')
  )
    return false
  const { pathname } = request.nextUrl
  if (publicPages.has(pathname) || LANDING_PAGE_HANDLE_RE.test(pathname)) return true
  if (
    /^\/(article|blog-post|discussion|link|story|domain|user|compare|podcasts)\/[^/]+$/.test(
      pathname,
    )
  )
    return true
  const topic = /^\/([^/]+)\/[^/]+\/(news|latest|reviews|referral-links)$/.exec(pathname)
  return !!topic && TOPIC_TYPE_SLUGS.has(topic[1]!)
}
