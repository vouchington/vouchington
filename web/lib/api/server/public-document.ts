import type { NextRequest } from 'next/server'

// Prefix-only Workers must reject home during rollout. Home requires both
// section acknowledgements and a complete body at the Worker.
const documentMarkers = new Map([
  ['/', 'home'],
  ['/explore', '1'],
  ['/plans', '1'],
])

export function publicDocumentFillMarker(request: NextRequest): string | undefined {
  if (
    request.method !== 'GET' ||
    request.headers.get('x-voucha-request-kind') !== 'cache-fill' ||
    request.headers.has('cookie') ||
    request.headers.has('authorization') ||
    request.headers.has('rsc')
  )
    return undefined
  return documentMarkers.get(request.nextUrl.pathname)
}
