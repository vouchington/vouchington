import { isPrivateDiscoveryPath } from '@ts-shared/route-classification'

// Paths that the Next.js proxy should skip entirely (Next.js internals, static assets).
const PROXY_BYPASS_EXACT_PATHS = ['/favicon.ico', '/storybook'] as const

const PROXY_BYPASS_PREFIX_PATHS = [
  '/_next/static/',
  '/_next/image',
  '/_next/data/',
  '/_next/',
  '/storybook/',
] as const

const STATIC_ASSET_PATH_PATTERN =
  /\.(?:avif|bmp|css|gif|ico|jpe?g|js|json|map|mjs|png|svg|txt|webmanifest|webp|woff2?)$/i

// Paths handled outside normal web-page proxy session validation.
// In production these are routed directly by the Cloudflare Worker to backend,
// sitemap S3, or other non-web origins; in dev they may still hit Next.js when
// accessed directly (bypassing the worker).
const BACKEND_PREFIX_PATHS = ['/api/', '/infra/', '/sitemaps/'] as const
const BACKEND_EXACT_PATHS = [
  '/authorize',
  '/register',
  '/revoke',
  '/sitemap.xml',
  '/token',
] as const

export function isBackendPath(pathname: string): boolean {
  return (
    BACKEND_PREFIX_PATHS.some(prefix => pathname.startsWith(prefix)) ||
    BACKEND_EXACT_PATHS.includes(pathname as (typeof BACKEND_EXACT_PATHS)[number])
  )
}

export function shouldBypassProxyPath(pathname: string): boolean {
  // URL detail pages can end in the extension of the URL they describe.
  if (
    isBackendPath(pathname) ||
    pathname.startsWith('/url/') ||
    pathname.startsWith('/data-point/')
  ) {
    return false
  }

  if (PROXY_BYPASS_EXACT_PATHS.includes(pathname as (typeof PROXY_BYPASS_EXACT_PATHS)[number])) {
    return true
  }

  if (PROXY_BYPASS_PREFIX_PATHS.some(prefix => pathname.startsWith(prefix))) {
    return true
  }

  return STATIC_ASSET_PATH_PATTERN.test(pathname)
}

// These destinations depend on identity, access or a notification lookup.
export function hasPrivateDestination(pathname: string): boolean {
  return (
    isPrivateDiscoveryPath(pathname) ||
    [
      '/notification-redirect',
      '/oauth/consent',
      '/crawlers',
      '/topic-claims',
      '/copyright/notices',
      '/copyright/email-review',
      '/copyright/review-queue',
    ].some(path => pathname === path || pathname.startsWith(`${path}/`)) ||
    /^\/landing\/[^/]+\/[^/]+\/analytics$/.test(pathname)
  )
}

// Next config redirects discard custom headers before the proxy runs.
export function experienceRedirect(path: string): string | null {
  if (path === '/data-points' || path === '/data-points/create')
    return path.replace('/data-points', '/experiences')
  if (path.startsWith('/data-point/') && path.length > '/data-point/'.length)
    return path.replace('/data-point/', '/experience/')
  if (
    /^\/(bank-account|card|instance|referral-program|rewards-program-status|rewards-program|source|topic)\/[^/]+\/data-points$/.test(
      path,
    )
  )
    return path.replace(/data-points$/, 'experiences')
  return null
}
