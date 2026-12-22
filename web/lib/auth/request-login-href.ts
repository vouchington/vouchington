import { headers } from 'next/headers'
import { buildLoginHref } from './login-url'

export async function requestLoginHref(): Promise<string> {
  const request = await headers()
  const pathname = request.get('x-pathname')
  // The /my layout and its pages must agree when both redirect.
  if (!pathname || pathname === '/my' || pathname.startsWith('/my/')) return buildLoginHref()
  const search = request.get('x-search')
  return buildLoginHref({ next: search ? `${pathname}?${search}` : pathname })
}
