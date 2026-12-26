import type { Context } from '@jongleberry/api-server'
import { isNativeClientTransportRequest } from '@modules/request-client-info'

/** Browser APIs always attach Origin or Sec-Fetch metadata to these unsafe requests. */
function hasBrowserMetadata(ctx: Context): boolean {
  return (
    ctx.req.headers.origin !== undefined ||
    Object.keys(ctx.req.headers).some(name => name.toLowerCase().startsWith('sec-fetch-'))
  )
}

export function assertNativeRequest(ctx: Context): void {
  if (hasBrowserMetadata(ctx)) ctx.throw(403, 'Browser requests are not allowed')
}

/**
 * The session origin for a sign-in route that web and native clients share. A page can send an
 * app's client headers but cannot remove its browser metadata, so it always gets a web session.
 */
export function getSharedRouteAuthOrigin(ctx: Context): 'web' | 'native' {
  return isNativeClientTransportRequest(ctx.req) && !hasBrowserMetadata(ctx) ? 'native' : 'web'
}
