import { NextResponse, type NextRequest } from 'next/server'
import { isBackendPath, experienceRedirect } from '@/lib/utils/routes'
import { getProxyClientHeaders } from './proxy'
import { tagCacheFill } from './cache-fill-tags'

function isPublicPageFill(request: NextRequest, response: NextResponse): boolean {
  return (
    request.method === 'GET' &&
    request.headers.get('x-voucha-request-kind') === 'cache-fill' &&
    !request.headers.has('cookie') &&
    !request.headers.has('authorization') &&
    !request.headers.has('rsc') &&
    // Email unsubscribe embeds the bearer token in its confirmation form.
    !request.nextUrl.searchParams.has('token') &&
    response.headers.get('Vary') !== '*'
  )
}

export function redirectMovedPage(request: NextRequest) {
  const destination = experienceRedirect(request.nextUrl.pathname)
  if (!destination) return null
  const response = new NextResponse(null, { status: 308 })
  const url = new URL(request.nextUrl.toString())
  url.pathname = destination
  response.headers.set('Location', url.href)
  if (isPublicPageFill(request, response)) response.headers.set('Cache-Control', 'public')
  return response
}

export async function preparePageResponse(
  request: NextRequest,
  requestHeaders: Headers,
  rewriteUrl: URL | null,
  backendUrl: string,
) {
  const response = rewriteUrl
    ? NextResponse.rewrite(rewriteUrl, { request: { headers: requestHeaders } })
    : NextResponse.next({ request: { headers: requestHeaders } })

  const result = await tagCacheFill(response, request, backendUrl, getProxyClientHeaders(request))

  if (!isBackendPath(request.nextUrl.pathname) && isPublicPageFill(request, response)) {
    if (result === 'missing-post') {
      // Render the catch-all 404. A second post lookup could race a restore and
      // share a real post without the author tag needed for account deletion.
      return NextResponse.rewrite(new URL('/missing-post', request.nextUrl.toString()), {
        request: { headers: requestHeaders },
        headers: { 'Cache-Control': 'public' },
      })
    }
    response.headers.set('Cache-Control', 'public')
  }

  return response
}
