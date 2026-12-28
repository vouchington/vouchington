import { readSession, renewSession } from '@/lib/auth/proxy-session'
import { NextResponse, type NextRequest, after } from 'next/server'
import { isbot } from 'isbot'
import { isBackendPath, shouldBypassProxyPath } from '@/lib/utils/routes'
import { safeFeatureFlagCookiePart } from '@/lib/feature-flags/shared'
import { recordProxyReferralAttribution, getProxyClientHeaders } from '@/lib/api/server/proxy'
import { tagPostDetailCacheFill } from '@/lib/api/server/post-detail-cache-tags'
import { LANDING_PAGE_HANDLE_RE } from '@/lib/utils/path'
import { isPublicDocument } from '@/lib/api/server/public-document'
import { hasGlobalPrivacyControlHeader } from '@/lib/privacy/global-privacy-control'
import { VOUCHA_BOT_SCORE_HEADER } from '@ts-shared/utils/bot-challenge'

/**
 * Records referral attribution after the response is sent. after() extends the edge runtime lifetime
 * so the promise isn't dropped before it resolves.
 */
function recordReferral(
  request: NextRequest,
  backendUrl: string,
  referrer: string,
  session: { dt: string; st: string },
) {
  const landingUrl = request.nextUrl.toString()
  const utmSource =
    request.nextUrl.searchParams.get('utm_source') ?? request.nextUrl.searchParams.get('ref')
  const utmMedium = request.nextUrl.searchParams.get('utm_medium')
  const utmCampaign = request.nextUrl.searchParams.get('utm_campaign')
  const utmContent = request.nextUrl.searchParams.get('utm_content')
  const utm =
    utmSource || utmMedium || utmCampaign || utmContent
      ? {
          utm_source: utmSource,
          utm_medium: utmMedium,
          utm_campaign: utmCampaign,
          utm_content: utmContent,
        }
      : undefined
  after(() =>
    recordProxyReferralAttribution(
      backendUrl,
      { referrer, landing_url: landingUrl, ...(utm ? { utm } : {}) },
      session,
      getProxyClientHeaders(request),
    ).catch((err: unknown) => {
      console.error('Attribution request failed:', err)
    }),
  )
}

async function proxy(request: NextRequest) {
  const backendUrl =
    process.env.API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:2900'
  // Defensive duplicate of `config.matcher`: skip Next internals and static assets entirely.
  if (shouldBypassProxyPath(request.nextUrl.pathname)) {
    return NextResponse.next()
  }
  const isBotRequest = isbot(request.headers.get('user-agent'))

  // A landing page credits its owner; any other page credits its `referrer` param.
  const routeLandingUsername = request.nextUrl.pathname.match(LANDING_PAGE_HANDLE_RE)?.[1] ?? null
  const routeLandingSlug = routeLandingUsername
    ? (request.nextUrl.pathname.split('/').filter(Boolean)[1] ?? null)
    : null
  const referrer = routeLandingUsername ?? request.nextUrl.searchParams.get('referrer')

  const isPageRequest = !isBackendPath(request.nextUrl.pathname)
  const session = readSession(request)
  if (!isBotRequest && isPageRequest && session.needsRenewal) {
    const renewal = renewSession(request)
    if (renewal) return renewal
  }
  const { dt: sessionDt, st: sessionSt } = session

  if (
    !hasGlobalPrivacyControlHeader(request.headers) &&
    !isBotRequest &&
    isPageRequest &&
    referrer &&
    sessionDt &&
    sessionSt
  ) {
    recordReferral(request, backendUrl, referrer, { dt: sessionDt, st: sessionSt })
  }

  // Strip auth headers unconditionally so clients cannot inject them.
  // They are re-set below only when the session is valid.
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete('x-voucha-client-ja4')
  requestHeaders.delete('x-user-id')
  requestHeaders.delete('x-device-token')
  requestHeaders.delete('x-session-token')
  requestHeaders.delete(VOUCHA_BOT_SCORE_HEADER)
  requestHeaders.delete('cookie')
  requestHeaders.set('x-pathname', request.nextUrl.pathname)
  requestHeaders.set('x-search', request.nextUrl.searchParams.toString())

  // Forward ff cookie unconditionally so feature flag overrides work for anonymous visitors
  const ffPart = safeFeatureFlagCookiePart(request.cookies.get('ff')?.value)

  // Set only the sanitized session cookies on the forwarded request.
  // Bot requests are excluded: bots don't need session auth and should not carry cookies
  // through this layer (avoids bypassing the session refresh cycle via spoofed UA).
  if (!isBotRequest && sessionDt && sessionSt) {
    // Intentionally replaces the entire Cookie header. Browser session auth is cookie-based;
    // other browser cookies are irrelevant to the backend.
    const cookieParts = [`dt=${sessionDt}`, `st=${sessionSt}`]
    if (ffPart) cookieParts.push(ffPart)
    requestHeaders.set('cookie', cookieParts.join('; '))
  } else if (ffPart) {
    requestHeaders.set('cookie', ffPart)
  }

  const rewriteUrl = routeLandingUsername ? new URL(request.nextUrl.toString()) : null
  if (rewriteUrl) {
    rewriteUrl.pathname = routeLandingSlug
      ? `/landing/${routeLandingUsername}/${routeLandingSlug}`
      : `/landing/${routeLandingUsername}`
  }

  const response = rewriteUrl
    ? NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } })

  await tagPostDetailCacheFill(response, request, backendUrl, getProxyClientHeaders(request))

  // Only the Worker supplies cache-fill, after discarding credentials. Acknowledge
  // public documents explicitly so it can distinguish Next's dynamic default
  // from private responses on other routes. The Worker owns all cache lifetimes.
  if (
    request.method === 'GET' &&
    request.headers.get('x-voucha-request-kind') === 'cache-fill' &&
    !request.headers.has('cookie') &&
    !request.headers.has('authorization') &&
    !request.headers.has('rsc') &&
    isPublicDocument(request.nextUrl.pathname) &&
    response.headers.get('Vary') !== '*'
  ) {
    response.headers.set('x-voucha-public-document', '1')
  }

  return response
}

export default proxy

// Next.js reads the matcher statically, so it cannot import the bypass lists from routes.ts.
// It must select exactly the paths where `shouldBypassProxyPath` is false; proxy.matcher.test.ts
// pins the two together (the extension list is case-sensitive here, so an uppercase asset still
// reaches the proxy and the runtime bypass skips it). Backend paths with an asset extension still
// run the proxy.
export const config = {
  matcher: [
    '/((?!_next/|favicon\\.ico$|storybook(?:/|$)|.*\\.(?:avif|bmp|css|gif|ico|jpe?g|js|json|map|mjs|png|svg|txt|webmanifest|webp|woff2?)$).*)',
    '/(api|infra|sitemaps)/:path*',
    '/url/:path*',
    '/sitemap.xml',
  ],
}
