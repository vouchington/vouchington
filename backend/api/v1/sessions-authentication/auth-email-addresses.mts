import { hasGlobalPrivacyControlHeaders } from '@modules/utils'
import { completeSignIn } from './complete-sign-in.mts'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import app from '../../app.mts'
import {
  requestEmailAddressLoginToken as requestEmailAddressLoginTokenFlow,
  loginWithEmailAddressToken as loginWithEmailAddressTokenFlow,
} from '@services/users'
import { setAuthenticationCookies } from '@modules/api-utils'
import { isHoneypotTriggered } from '@services/honeypot'
import { getEmailCodeRequestMinIntervalSeconds } from '@services/users/email-auth-limits-config'
import { verifyCaptchaOrAttestation } from '@services/captcha'
import { getDeviceContext } from './device-context.mts'
import { parseJsonBody, validateRequestContract } from '../../response-helpers.mts'
import { assertNativeRequest } from './native-request.mts'

import type { Context } from '@jongleberry/api-server'

type EmailAddressTokenBody = {
  emailAddress?: string
  email_address?: string
  cfTurnstileResponse?: string
  cf_turnstile_response?: string
  dt?: string
  st?: string
  ui_locale?: string | null
  hp_website?: string
  hp_phone?: string
}

type EmailAddressLoginBody = {
  emailAddress?: string
  email_address?: string
  token?: string
  dt?: string
  st?: string
  hp_website?: string
  hp_phone?: string
}

app
  .route('/api/v1/auth/email-address/tokens')
  .post(ctx => requestEmailToken(ctx, 'POST:/api/v1/auth/email-address/tokens', false))
app
  .route('/api/v1/auth/native/email-address/tokens')
  .post(ctx => requestEmailToken(ctx, 'POST:/api/v1/auth/native/email-address/tokens', true))

async function requestEmailToken(ctx: Context, routeKey: string, native: boolean): Promise<void> {
  if (native) assertNativeRequest(ctx)
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  let body: EmailAddressTokenBody
  try {
    body = normalizeEmailAddressJsonBody(
      (await parseJsonBody(ctx, '100kb')) as EmailAddressTokenBody,
    )
  } catch (err) {
    await ctx.applyRouteRateLimit(routeKey)
    throw err
  }
  await applyEmailAddressRouteRateLimit(ctx, routeKey, body)

  validateRequestContract(ctx, routeKey, { body })

  if (isHoneypotTriggered(body as Record<string, unknown>)) {
    ctx.json({
      email_address: body.emailAddress || body.email_address || '',
      resend_after_seconds: getEmailCodeRequestMinIntervalSeconds(),
    })
    return
  }

  const emailAddress = body.emailAddress || body.email_address
  ctx.assert(emailAddress, 422, 'emailAddress is required')

  // ast-grep-ignore: no-three-sequential-awaits -- captcha or attestation rejection must prevent session recovery credential rotation and login-token creation
  await verifyCaptchaOrAttestation(ctx, body, {
    actionTag: 'auth.email-address-tokens',
    fieldNames: ['cf_turnstile_response', 'cfTurnstileResponse'],
  })

  const sessionData = await ctx.getSessionTokenData(body.st, body.dt)
  const result = await requestEmailAddressLoginTokenFlow({
    emailAddress,
    ip: ctx.ip,
    deviceId: sessionData.did,
    sessionId: sessionData.sid,
    uiLocale: body.ui_locale,
  })
  ctx.json({
    email_address: result.emailAddress,
    resend_after_seconds: result.resendAfterSeconds,
  })
}

app
  .route('/api/v1/auth/email-address/login')
  .post(ctx => loginWithEmailToken(ctx, 'POST:/api/v1/auth/email-address/login', false))
app
  .route('/api/v1/auth/native/email-address/login')
  .post(ctx => loginWithEmailToken(ctx, 'POST:/api/v1/auth/native/email-address/login', true))

async function loginWithEmailToken(ctx: Context, routeKey: string, native: boolean): Promise<void> {
  if (native) assertNativeRequest(ctx)
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  let body: EmailAddressLoginBody
  try {
    body = normalizeEmailAddressJsonBody(
      (await parseJsonBody(ctx, '100kb')) as EmailAddressLoginBody,
    )
  } catch (err) {
    await ctx.applyRouteRateLimit(routeKey)
    throw err
  }
  await applyEmailAddressRouteRateLimit(ctx, routeKey, body)

  if (isHoneypotTriggered(body as Record<string, unknown>)) {
    ctx.throw(401, 'Invalid email address or one-time password')
  }

  validateRequestContract(ctx, routeKey, { body })
  const emailAddress = body.emailAddress || body.email_address
  const { token } = body
  ctx.assert(emailAddress, 422, 'emailAddress is required')
  ctx.assert(token, 422, 'token is required')

  const sessionData = await ctx.getSessionTokenData(body.st, body.dt)
  const deviceClass = 'dc' in sessionData ? sessionData.dc : undefined
  const result = await loginWithEmailAddressTokenFlow({
    emailAddress,
    token,
    ip: ctx.ip,
    deviceId: sessionData.did,
    sessionId: sessionData.sid,
    mergeAnonymousHistory: !sessionData.uid && !hasGlobalPrivacyControlHeaders(ctx.req.headers),
    deviceClass,
    deviceContext: getDeviceContext(ctx),
    authOrigin: native ? 'native' : 'web',
  })

  if (result.mfaRequired) {
    ctx.json({ mfa_required: true, login_attempt_id: result.loginAttemptId })
    return
  }

  setAuthenticationCookies(ctx, {
    dt: result.deviceToken.token,
    st: result.sessionToken.token,
    deviceClass: result.deviceToken.payload.dc,
  })
  await completeSignIn(ctx, result, sessionData)

  ctx.json({
    user: result.user,
    did: result.deviceToken.payload.did,
    sid: result.sessionToken.payload.sid,
    uid: result.user.id,
    ...(isNativeClientTransportRequest(ctx.req) && {
      dt: result.deviceToken,
      st: result.sessionToken,
    }),
    session: result.sessionToken.payload,
  })
}

function normalizeEmailAddressJsonBody<Body>(parsed: Body): Body {
  const isPlainObject = parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
  return isPlainObject ? parsed : ({} as Body)
}

async function applyEmailAddressRouteRateLimit(
  ctx: Context,
  routeKey: string,
  body: { dt?: unknown; st?: unknown },
): Promise<void> {
  const deviceToken = typeof body.dt === 'string' && body.dt.length > 0 ? body.dt : undefined
  const sessionToken = typeof body.st === 'string' && body.st.length > 0 ? body.st : undefined

  if (deviceToken && sessionToken) {
    await ctx.applyRouteRateLimit(routeKey, { deviceToken, sessionToken })
    return
  }

  await ctx.applyRouteRateLimit(routeKey)
}
