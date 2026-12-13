import { createCodedError } from '@vouchington/sentry'
import { AUTH_REQUIRED } from '@modules/on-error/error-codes'
import type { Context } from '@jongleberry/api-server'
import type { PrivateUser } from '@services/users/types'
import type { PageInfo } from '@voucha/types/pagination'
import { isUUID } from '@modules/utils'
import { RuntimeRequestValidatorRegistry } from '@services/runtime-request-validation'
import { assertNotSuspended } from '@services/users/suspension-guard'

declare module '@jongleberry/api-server' {
  interface Context {
    /** Operation key of the last request contract validation; test enforcement compares it to the route. */
    requestContractValidatedOperation?: string
  }
}
import { withOverlappedRateLimit } from '@vouchington/rate-limit'
import { enforceLowScoreBotChallenge } from './bot-challenge.mts'
import { hasSignedWebRefreshCredential } from './optional-web-session-renewal.mts'
export { setAnonymousPublicCacheHeaders } from './cache-headers.mts'

const SUSPENDED_EXCEPTION_ROUTES = [
  'POST:/api/v1/appeals',
  'DELETE:/api/v1/my/consents/:type',
  'DELETE:/api/v1/my/eval-provider-keys/:keyId',
  'DELETE:/api/v1/users/:idOrSlug',
  'POST:/api/v1/users/:idOrSlug/data-request',
  'POST:/api/v1/memberships/billing-portal-sessions',
  'POST:/api/v1/markdown/preview',
] as const
type SuspendedExceptionRoute = (typeof SUSPENDED_EXCEPTION_ROUTES)[number]
const SUSPENDED_PROTOCOL_ROUTES = [
  'POST:/api/v1/auth/oauth/:provider/continue',
  'POST:/api/v1/auth/oauth/:provider/authorizations',
  'POST:/api/v1/auth/oauth/authorizations/:flowId/complete',
  'POST:/api/v1/copyright-notices/:id/guest-filings',
] as const
type SuspendedProtocolRoute = (typeof SUSPENDED_PROTOCOL_ROUTES)[number]

function isUnsafeRoute(routeId: string): boolean {
  return /^(POST|PUT|PATCH|DELETE):/.test(routeId)
}

function assertActiveForRoute(currentUser: PrivateUser | null, routeId: string): void {
  if (isUnsafeRoute(routeId)) assertNotSuspended(currentUser)
}

export async function requireAuth(ctx: Context, routeId: string): Promise<PrivateUser> {
  const { value: currentUser, settleRateLimit } = await withOverlappedRateLimit(ctx, routeId, () =>
    ctx.getCurrentUser(),
  )
  if (!currentUser) return rejectAnonymous(settleRateLimit)
  const signatureError = captureSignatureVerificationError(ctx)
  await settleBeforeSignatureError(settleRateLimit, signatureError)
  assertActiveForRoute(currentUser, routeId)
  await enforceLowScoreBotChallenge(ctx)
  return currentUser
}
export async function requireAuthForSuspendedException(
  ctx: Context,
  routeId: SuspendedExceptionRoute,
): Promise<PrivateUser> {
  if (!SUSPENDED_EXCEPTION_ROUTES.includes(routeId))
    throw new Error(`Unapproved suspension exception: ${routeId}`)
  const { value: currentUser, settleRateLimit } = await withOverlappedRateLimit(ctx, routeId, () =>
    ctx.getCurrentUser(),
  )
  if (!currentUser) return rejectAnonymous(settleRateLimit)
  const signatureError = captureSignatureVerificationError(ctx)
  await settleSignatureAndBotChallenge(ctx, settleRateLimit, signatureError)
  return currentUser
}
export async function getOptionalAuthAndRateLimit(
  ctx: Context,
  routeId: string,
): Promise<PrivateUser | null> {
  const signatureError = captureSignatureVerificationError(ctx)
  const { value: currentUser, settleRateLimit } = await withOverlappedRateLimit(ctx, routeId, () =>
    ctx.getCurrentUser(),
  )
  await settleBeforeSignatureError(settleRateLimit, signatureError)
  if (!currentUser && (await hasSignedWebRefreshCredential(ctx)))
    throw createCodedError(401, 'Unauthorized', AUTH_REQUIRED)
  assertActiveForRoute(currentUser, routeId)
  await enforceLowScoreBotChallenge(ctx)
  return currentUser
}
export async function getOptionalProtocolAuthAndRateLimit(
  ctx: Context,
  routeId: SuspendedProtocolRoute,
): Promise<PrivateUser | null> {
  if (!SUSPENDED_PROTOCOL_ROUTES.includes(routeId))
    throw new Error(`Unapproved protocol route: ${routeId}`)
  const signatureError = captureSignatureVerificationError(ctx)
  const { value: currentUser, settleRateLimit } = await withOverlappedRateLimit(ctx, routeId, () =>
    ctx.getCurrentUser(),
  )
  await settleSignatureAndBotChallenge(ctx, settleRateLimit, signatureError)
  return currentUser
}
export async function requireAuthAndRateLimit(
  ctx: Context,
  canFn: (user: PrivateUser) => boolean,
  routeId: string,
): Promise<PrivateUser> {
  const currentUser = await requireUserAfterAnonRateLimit(ctx, routeId)
  ctx.assert(canFn(currentUser), 403, 'Forbidden')
  const signatureError = captureSignatureVerificationError(ctx)
  await applyRouteRateLimitBeforeSignatureError(ctx, routeId, signatureError)
  assertActiveForRoute(currentUser, routeId)
  await enforceLowScoreBotChallenge(ctx)
  return currentUser
}
export function validateUUIDParam(ctx: Context, name: string): string {
  const value = ctx.params[name] ?? ''
  const label = name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/Id$/, 'ID')
  ctx.assert(isUUID(value), 422, `Invalid ${label}`)
  return value
}
/**
 * Validates the declared path/query/JSON carriers of a generated request contract, throwing 422
 * with the registry's redacted message on failure. The registry does not enforce call order —
 * the caller must invoke this after the route's existing preamble and before handing any carrier
 * value to a service. For an authenticated route that preamble is authentication and any
 * ownership/suspension checks, so unauthorized callers never see a schema diagnostic. For a
 * public/anonymous route (no auth step exists) it is instead the route's rate limiter and any
 * honeypot or attempt-limit counters, so a malformed-shape probe still counts against them rather
 * than short-circuiting for free. Unknown operations fail closed with a thrown `Error` (not a
 * 422) — see `RuntimeRequestValidatorRegistry.validateAuthenticated`.
 */
export function validateRequestContract(
  ctx: Context,
  operation: string,
  input: Parameters<RuntimeRequestValidatorRegistry['validateAuthenticated']>[1],
): void {
  const error = RuntimeRequestValidatorRegistry.shared.validateAuthenticated(operation, input)
  ctx.requestContractValidatedOperation = operation
  if (error) ctx.throw(422, error.message)
}
export async function parseJsonBody<T = unknown>(ctx: Context, maxSize = '1mb'): Promise<T> {
  const body: unknown = await ctx.request.json(maxSize)
  ctx.assert(
    body !== null && typeof body === 'object' && !Array.isArray(body),
    422,
    'Invalid request body',
  )
  return body as T
}
export const EMPTY_PAGE_INFO: PageInfo = {
  has_next_page: false,
  end_cursor: null,
  start_cursor: null,
}
function captureSignatureVerificationError(ctx: Context): Promise<unknown> {
  return ctx
    .verifyAttestedRequestSignature()
    .then(() => null)
    .catch((err: unknown) => err)
}
async function requireUserAfterAnonRateLimit(ctx: Context, routeId: string): Promise<PrivateUser> {
  const currentUser = await ctx.getCurrentUser()
  if (currentUser) return currentUser
  await ctx.applyRouteRateLimit(routeId)
  throw createCodedError(401, 'Unauthorized', AUTH_REQUIRED)
}
// The anonymous outcome (including a session uid with no user row): the limiter was charged once
// alongside the user fetch, so surface its 429 first, then the 401.
async function rejectAnonymous(settleRateLimit: () => Promise<void>): Promise<never> {
  await settleRateLimit()
  throw createCodedError(401, 'Unauthorized', AUTH_REQUIRED)
}
async function settleBeforeSignatureError(
  settleRateLimit: () => Promise<void>,
  signatureError: Promise<unknown>,
): Promise<void> {
  await settleRateLimit()
  await throwSignatureError(signatureError)
}
async function settleSignatureAndBotChallenge(
  ctx: Context,
  settleRateLimit: () => Promise<void>,
  signatureError: Promise<unknown>,
): Promise<void> {
  await settleBeforeSignatureError(settleRateLimit, signatureError)
  await enforceLowScoreBotChallenge(ctx)
}
async function applyRouteRateLimitBeforeSignatureError(
  ctx: Context,
  routeId: string,
  signatureError: Promise<unknown>,
): Promise<void> {
  await ctx.applyRouteRateLimit(routeId)
  await throwSignatureError(signatureError)
}
async function throwSignatureError(signatureError: Promise<unknown>): Promise<void> {
  const error = await signatureError
  if (error)
    throw error instanceof Error
      ? error
      : new Error('Signature verification failed', { cause: error })
}
