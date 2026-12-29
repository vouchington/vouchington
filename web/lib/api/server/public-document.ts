import type { NextRequest } from 'next/server'

// Home also requires both section acknowledgements and a complete body at the Worker.
// A 200 alone cannot distinguish a healthy page from a streamed fallback.
export function isPublicDocumentFill(request: NextRequest): boolean {
  return (
    request.method === 'GET' &&
    request.headers.get('x-voucha-request-kind') === 'cache-fill' &&
    !request.headers.has('cookie') &&
    !request.headers.has('authorization') &&
    !request.headers.has('rsc') &&
    (request.nextUrl.pathname === '/' ||
      request.nextUrl.pathname === '/explore' ||
      request.nextUrl.pathname === '/plans')
  )
}
