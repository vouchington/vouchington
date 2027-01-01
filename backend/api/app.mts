import { VOUCHA_REQUEST_KIND_HEADER } from '@ts-shared/request-client-info'
import { setPublicCacheHeaders, setPrivateNoStoreCacheHeaders } from './cache-headers.mts'
import { isDeployedEnvironment } from '@ts-shared/deploy-environment'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { verifyDeviceJwt, type DeviceTokenPayload } from '@ts-shared/session-jwt'
import { v7 } from 'uuid'
import onError from '@modules/on-error'
import { createRequestClientInfoListener } from '@modules/request-client-info/listener'
import {
  CONTRIBUTION_QUOTA_EXCEEDED,
  NAME_SEARCH_TOO_LONG,
  POSTING_COOLDOWN,
  POST_MARKDOWN_TOO_LONG,
  STRUCTURED_DATA_FIELD_REQUIRED,
  STRUCTURED_DATA_INVALID,
} from '@modules/on-error/error-codes'
import { isRequestClientInfoEnforced } from '@services/request-client-info'
import { canUpgradeContributionLimit } from '@services/contribution-gating/can-upgrade'
import { verifyDeviceAndSessionTokens } from '@services/jwt-session'
import { createOriginGuardedListener as createListenerWithOriginGuard } from './app-origin-guard.mts'
import { createVouchaApiApp } from './create-voucha-api-app.mts'
import { createRequestContextListener } from './context/request-context.mts'
import {
  createSlowRequestLogListener,
  type SlowRequestLogOptions,
} from './context/slow-request-log.mts'
import applyContext from './context/index.mts'
import applyRateLimitContext from './context/rate-limit.mts'
import applyRequestVerificationContext from './context/request-verification.mts'
import {
  buildApiErrorEnvelope,
  getErrorStatus,
  normalizeErrorForLogging,
} from '@vouchington/server-utils/api-errors'
import { MembershipGrantConflict } from '@services/memberships'
import { isBotChallengeRequiredError } from './bot-challenge.mts'

type HttpListener = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>

const cfWorkerSecret = process.env.CF_WORKER_SECRET
const isDev = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test'
if (!cfWorkerSecret) {
  if (!isDev) {
    throw new Error(
      'CF_WORKER_SECRET is not set — refusing to start with origin validation disabled',
    )
  }
  if (process.env.NODE_ENV === 'development') {
    console.warn('CF_WORKER_SECRET not set — origin validation disabled (dev)')
  }
} else if (cfWorkerSecret.length < 32) {
  if (!isDev) {
    throw new Error(
      'CF_WORKER_SECRET is too short (minimum 32 characters) — generate with: openssl rand -hex 32',
    )
  }
  if (process.env.NODE_ENV === 'development') {
    console.warn(
      'CF_WORKER_SECRET is too short (minimum 32 characters) — origin validation degraded (dev)',
    )
  }
}

const app = createVouchaApiApp()
const contributionRetryCodes = new Set([CONTRIBUTION_QUOTA_EXCEEDED, POSTING_COOLDOWN])
/** 422 errors that also send the `limit` that was exceeded. */
const limitErrorCodes = new Set<string | undefined>([
  'community_list_feed_limit_reached',
  NAME_SEARCH_TOO_LONG,
  POST_MARKDOWN_TOO_LONG,
])

export default app

export function createOriginGuardedListener(
  listener: HttpListener,
  secret: string | undefined = cfWorkerSecret,
): HttpListener {
  return createListenerWithOriginGuard(createApiRequestGuardedListener(listener), secret)
}

export function createApiRequestGuardedListener(
  listener: HttpListener,
  slowRequestLogOptions?: SlowRequestLogOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return createRequestContextListener(
    createSlowRequestLogListener(
      createRequestClientInfoListener(listener, {
        isEnforced: isRequestClientInfoEnforced,
        mintDeviceId: v7,
        verifyDeviceIdentity: verifyRequestDeviceIdentity,
      }),
      req => app.matchRoute(req.method ?? 'GET', req.url ?? '/')?.template,
      slowRequestLogOptions,
    ),
  )
}

async function verifyRequestDeviceIdentity(
  deviceToken: string,
  sessionToken: string | undefined,
): Promise<Pick<DeviceTokenPayload, 'did' | 'dc'> | null> {
  const paired = sessionToken
    ? await verifyDeviceAndSessionTokens({ deviceToken, sessionToken })
    : false
  const verified = paired || (await verifyDeviceJwt(deviceToken))
  if (!verified) return null
  return { did: verified.did, dc: verified.dc }
}

function readRetryAfterSeconds(error: unknown): number | undefined {
  return error instanceof Error &&
    'retryAfterSeconds' in error &&
    typeof error.retryAfterSeconds === 'number' &&
    Number.isSafeInteger(error.retryAfterSeconds) &&
    error.retryAfterSeconds > 0
    ? error.retryAfterSeconds
    : undefined
}

applyContext(app)
applyRateLimitContext(app)
applyRequestVerificationContext(app)
app.on('error', (err: Error) => onError(normalizeErrorForLogging(err)))

app.errorHandler((ctx, error: unknown) => {
  if (ctx.res.headersSent) return
  const rawRequestId = ctx.req.headers['x-request-id']
  const requestId = Array.isArray(rawRequestId) ? rawRequestId[0] : rawRequestId
  // A route must opt in before a miss. Never replay request IDs or debug stacks.
  const publicRoute = ctx.res.getHeader('Cache-Control') === 'public'
  const sharedMiss =
    publicRoute &&
    ctx.req.method === 'GET' &&
    ctx.req.headers[VOUCHA_REQUEST_KIND_HEADER] === 'cache-fill' &&
    getErrorStatus(error) === 404
  if (publicRoute && !sharedMiss) setPrivateNoStoreCacheHeaders(ctx)
  const { status, body } = buildApiErrorEnvelope(error, {
    exposeDetails: !sharedMiss && !isDeployedEnvironment(),
    requestId: sharedMiss ? undefined : requestId,
  })
  const retryAfterSeconds = status === 429 ? readRetryAfterSeconds(error) : undefined
  if (retryAfterSeconds !== undefined) {
    ctx.set('Retry-After', String(retryAfterSeconds))
  }
  ctx.setStatus(status)
  if (error instanceof MembershipGrantConflict) {
    ctx.json({ ...body, details: error.details })
  } else if (isBotChallengeRequiredError(error)) {
    ctx.json({ ...body, action: error.action })
  } else if (status === 429 && contributionRetryCodes.has(body.code ?? '')) {
    ctx.json({
      ...body,
      ...(retryAfterSeconds !== undefined ? { retry_after_seconds: retryAfterSeconds } : {}),
      ...(body.code === CONTRIBUTION_QUOTA_EXCEEDED && ctx.currentUser
        ? {
            can_upgrade: canUpgradeContributionLimit(
              ctx.currentUser,
              ctx.currentUser.membership_plan ?? null,
            ),
          }
        : {}),
    })
  } else if (
    status === 422 &&
    limitErrorCodes.has(body.code) &&
    error instanceof Error &&
    'limit' in error &&
    typeof error.limit === 'number'
  ) {
    ctx.json({ ...body, limit: error.limit })
  } else if (
    status === 409 &&
    body.code === 'COMMUNITY_BAN_LIFT_ALL_LIMIT_REACHED' &&
    error instanceof Error &&
    'cap' in error &&
    typeof error.cap === 'number'
  ) {
    ctx.json({ ...body, cap: error.cap })
  } else if (
    status === 422 &&
    (body.code === STRUCTURED_DATA_FIELD_REQUIRED || body.code === STRUCTURED_DATA_INVALID) &&
    error instanceof Error &&
    'field' in error &&
    typeof error.field === 'string'
  ) {
    ctx.json({ ...body, field: error.field })
  } else {
    ctx.json(body)
  }
})

app.notFoundHandler(ctx => {
  if (ctx.req.method === 'GET' && ctx.req.headers[VOUCHA_REQUEST_KIND_HEADER] === 'cache-fill')
    setPublicCacheHeaders(ctx)
  ctx.setStatus(404)
  ctx.json({ message: 'Not Found', code: 'NOT_FOUND' })
})
