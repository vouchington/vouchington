import type { Context } from '@jongleberry/api-server'
import { buildApiErrorEnvelope, getErrorStatus } from '@vouchington/server-utils/api-errors'
import { VOUCHA_REQUEST_KIND_HEADER } from '@ts-shared/request-client-info'
import { setPublicCacheHeaders, setPrivateNoStoreCacheHeaders } from './cache-headers.mts'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'

function isCacheFill(ctx: Context): boolean {
  return ctx.req.method === 'GET' && ctx.req.headers[VOUCHA_REQUEST_KIND_HEADER] === 'cache-fill'
}

export function prepareApiError(ctx: Context, error: unknown) {
  const rawRequestId = ctx.req.headers['x-request-id']
  const requestId = Array.isArray(rawRequestId) ? rawRequestId[0] : rawRequestId
  // A route must opt in before a miss. Never replay request IDs or debug stacks.
  const publicRoute = ctx.res.getHeader('Cache-Control') === 'public'
  const sharedMiss = publicRoute && isCacheFill(ctx) && getErrorStatus(error) === 404
  if (publicRoute && !sharedMiss) setPrivateNoStoreCacheHeaders(ctx)
  return buildApiErrorEnvelope(error, {
    exposeDetails: !sharedMiss && !isDeployedEnvironment(),
    requestId: sharedMiss ? undefined : requestId,
  })
}

export function sendUnknownRoute(ctx: Context) {
  if (isCacheFill(ctx)) setPublicCacheHeaders(ctx)
  ctx.setStatus(404)
  ctx.json({ message: 'Not Found', code: 'NOT_FOUND' })
}
