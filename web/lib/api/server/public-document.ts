import type { NextRequest } from 'next/server'

// Only routes whose complete set of optional reads is checked by loadRootLayoutData.
// A 200 alone cannot distinguish a healthy page from a streamed fallback.
export function isPublicDocumentFill(request: NextRequest): boolean {
  return (
    request.method === 'GET' &&
    request.headers.get('x-voucha-request-kind') === 'cache-fill' &&
    !request.headers.has('cookie') &&
    !request.headers.has('authorization') &&
    !request.headers.has('rsc') &&
    (request.nextUrl.pathname === '/explore' || request.nextUrl.pathname === '/plans')
  )
}
