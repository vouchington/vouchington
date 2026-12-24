import { headers } from 'next/headers'
import { buildLoginHref } from './login-url'

export async function requestLoginHref(): Promise<string> {
  const request = await headers()
  const pathname = request.get('x-pathname')
  if (!pathname) return buildLoginHref()
  const search = request.get('x-search')
  return buildLoginHref({ next: search ? `${pathname}?${search}` : pathname })
}
