import { NextResponse, type NextRequest } from 'next/server'
import { decodeDeviceJwt, decodeSessionJwt } from '@ts-shared/session-jwt'
import { getSessionRenewalNext, SESSION_RENEWAL_PATH } from './session-renewal-url'

/** The session cookies of a request. This decides what to forward and never authorizes a user. */
export function readSession(request: NextRequest) {
  const dt = request.cookies.get('dt')?.value
  const st = request.cookies.get('st')?.value
  const stPayload = st ? decodeSessionJwt(st) : null
  const refreshIdentity = dt ? decodeDeviceJwt(dt) : null
  const isAuthenticated =
    (typeof stPayload?.uid === 'string' && stPayload.uid.length > 0) ||
    (refreshIdentity?.client === 'web' && typeof refreshIdentity.refresh_uid === 'string')
  const accessExpired =
    !stPayload ||
    typeof stPayload.exp !== 'number' ||
    Math.floor(Date.now() / 1000) >= stPayload.exp
  const needsRenewal = isAuthenticated && accessExpired
  // SSR forwards only still-valid access credentials; renewal is serialized in the browser.
  if (!dt || !st || accessExpired) return { needsRenewal, dt: undefined, st: undefined }
  return { needsRenewal, dt, st }
}

/** Redirects a page request to renewal, answers a prefetch with a 204, or returns null to carry on. */
export function renewSession(request: NextRequest): NextResponse | null {
  const isRenewalOrLogin = [SESSION_RENEWAL_PATH, '/login'].includes(
    request.nextUrl.pathname.replace(/(?<!\/)\/+$/u, ''),
  )
  if (isRenewalOrLogin || !['GET', 'HEAD'].includes(request.method)) return null
  // Prefetch must not rotate cookies or cache a login/renewal redirect for a later navigation.
  if (
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch'
  )
    return new NextResponse(null, { status: 204 })
  const destination = new URL(SESSION_RENEWAL_PATH, request.nextUrl.toString())
  const currentUrl = new URL(request.nextUrl.toString())
  destination.searchParams.set(
    'next',
    getSessionRenewalNext(`${currentUrl.pathname}${currentUrl.search}`),
  )
  return NextResponse.redirect(destination, { headers: { 'Cache-Control': 'private, no-store' } })
}
