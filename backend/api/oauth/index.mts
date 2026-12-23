import app from '../app.mts'
import {
  OAuthProtocolError,
  parseClientAuthentication,
  requiredFormValue,
} from '@vouchington/oauth-server'
import {
  getOptionalAuthAndRateLimit,
  parseJsonBody,
  requireAuth,
  validateUUIDParam,
  validateRequestContract,
} from '../response-helpers.mts'
import {
  authenticateOAuthClient,
  beginValidatedOAuthAuthorizationRequest,
  approveOAuthAuthorizationRequest,
  createOAuthBrowserBindingHash,
  denyOAuthAuthorizationRequest,
  getOAuthAuthorizationErrorRedirect,
  getOAuthAuthorizationRequestForUser,
  registerOAuthClient,
  revokeOAuthToken,
  validateOAuthAuthorizationRequest,
  type OAuthClient,
} from '@services/oauth-authorization-server'
import type { Context } from '@jongleberry/api-server'
import { assertNotSuspended } from '@services/users'
import {
  parseFormBody,
  parseOAuthRegistrationBody,
  queryString,
  redirect,
  sendOAuthError,
  sendOAuthAuthorizationErrorPage,
  setOAuthResponseHeaders,
} from './protocol-helpers.mts'
import { exchangeOAuthTokenGrant } from './token-grant.mts'
import './discovery.mts'
import './native-session-tokens.mts'

const FORM_MEDIA_TYPES = ['application/x-www-form-urlencoded'] as const

app.route('/authorize').get(async (ctx: Context) => {
  setOAuthResponseHeaders(ctx)
  let errorRedirectClient: OAuthClient | null = null
  try {
    const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/authorize')
    const parameters = {
      clientId: queryString(ctx, 'client_id'),
      codeChallenge: ctx.query.code_challenge,
      codeChallengeMethod: ctx.query.code_challenge_method,
      redirectUri: queryString(ctx, 'redirect_uri'),
      resource: ctx.query.resource,
      responseType: ctx.query.response_type,
      scope: ctx.query.scope,
      state: ctx.query.state,
    }
    const validated = await validateOAuthAuthorizationRequest(parameters, client => {
      errorRedirectClient = client
    })
    if (!currentUser) {
      redirect(ctx, `/login?next=${encodeURIComponent(ctx.req.url ?? '/authorize')}`)
      return
    }
    assertNotSuspended(currentUser)
    const session = await ctx.getSessionTokenData()
    const result = await beginValidatedOAuthAuthorizationRequest(
      { deviceId: session.did, sessionId: session.sid, userId: currentUser.id },
      validated,
    )
    redirect(ctx, `/oauth/consent?request_id=${encodeURIComponent(result.request_id)}`)
  } catch (err) {
    if (!(err instanceof OAuthProtocolError)) throw err
    const location = await getOAuthAuthorizationErrorRedirect(
      {
        clientId: queryString(ctx, 'client_id'),
        redirectUri: queryString(ctx, 'redirect_uri'),
        state: ctx.query.state,
        error: err,
      },
      errorRedirectClient,
    )
    if (location) {
      redirect(ctx, location)
      return
    }
    sendOAuthAuthorizationErrorPage(ctx, err)
  }
})

app.route('/register').post(async (ctx: Context) => {
  setOAuthResponseHeaders(ctx)
  await ctx.applyRouteRateLimit('POST:/register', { identityMode: 'ip-only' })
  try {
    const client = await registerOAuthClient(await parseOAuthRegistrationBody(ctx))
    ctx.setStatus(201)
    ctx.json(client)
  } catch (err) {
    if (!(err instanceof OAuthProtocolError)) throw err
    sendOAuthError(ctx, err)
  }
})

app.route('/token').post(
  async (ctx: Context) => {
    setOAuthResponseHeaders(ctx)
    await ctx.applyRouteRateLimit('POST:/token', { identityMode: 'ip-only' })
    try {
      const form = await parseFormBody(ctx)
      const client = parseClientAuthentication(ctx.req.headers.authorization, form)
      await authenticateOAuthClient(client.clientId, client.clientSecret)
      ctx.json(await exchangeOAuthTokenGrant(form, client))
    } catch (err) {
      if (!(err instanceof OAuthProtocolError)) throw err
      sendOAuthError(ctx, err)
    }
  },
  { acceptedMediaTypes: FORM_MEDIA_TYPES },
)

app.route('/revoke').post(
  async (ctx: Context) => {
    setOAuthResponseHeaders(ctx)
    await ctx.applyRouteRateLimit('POST:/revoke', { identityMode: 'ip-only' })
    try {
      const form = await parseFormBody(ctx)
      const client = parseClientAuthentication(ctx.req.headers.authorization, form)
      await revokeOAuthToken({
        clientId: client.clientId,
        clientSecret: client.clientSecret,
        token: requiredFormValue(form, 'token'),
      })
      ctx.setStatus(200)
      ctx.response.empty()
    } catch (err) {
      if (!(err instanceof OAuthProtocolError)) throw err
      sendOAuthError(ctx, err)
    }
  },
  { acceptedMediaTypes: FORM_MEDIA_TYPES },
)

app.route('/api/v1/oauth/authorization-requests/:id').get(async (ctx: Context) => {
  setOAuthResponseHeaders(ctx)
  const authorizationContext = await getOAuthAuthorizationReadContext(
    ctx,
    'GET:/api/v1/oauth/authorization-requests/:id',
  )
  const request = await getOAuthAuthorizationRequestForUser(
    authorizationContext.userId,
    validateUUIDParam(ctx, 'id'),
    authorizationContext.browserBindingHash,
  )
  ctx.assert(request, 404, 'Not Found')
  validateRequestContract(ctx, 'GET:/api/v1/oauth/authorization-requests/:id', { path: ctx.params })
  ctx.json({ authorization_request: request })
})

app.route('/api/v1/oauth/authorization-requests/:id/decisions').post(async (ctx: Context) => {
  setOAuthResponseHeaders(ctx)
  const currentUser = await requireAuth(
    ctx,
    'POST:/api/v1/oauth/authorization-requests/:id/decisions',
  )
  assertNotSuspended(currentUser)
  const body = await parseJsonBody<{ decision?: unknown; re_auth_token?: string }>(ctx)
  ctx.assert(body?.decision === 'approve' || body?.decision === 'deny', 422, 'Invalid decision')
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'POST:/api/v1/oauth/authorization-requests/:id/decisions', {
    path: ctx.params,
    body,
  })
  const session = await ctx.getSessionTokenData()
  const browserBindingHash = createOAuthBrowserBindingHash(session.did, session.sid)
  const result =
    body.decision === 'approve'
      ? await approveOAuthAuthorizationRequest(
          { userId: currentUser.id, session, reAuthToken: body.re_auth_token },
          id,
          browserBindingHash,
          'mfa_at' in session ? session.mfa_at : undefined,
        )
      : await denyOAuthAuthorizationRequest(currentUser.id, id, browserBindingHash)
  ctx.json(result)
})
async function getOAuthAuthorizationReadContext(
  ctx: Context,
  routeKey: 'GET:/api/v1/oauth/authorization-requests/:id',
): Promise<{ browserBindingHash: string; userId: string }> {
  const currentUser = await requireAuth(ctx, routeKey)
  const session = await ctx.getSessionTokenData()
  return {
    browserBindingHash: createOAuthBrowserBindingHash(session.did, session.sid),
    userId: currentUser.id,
  }
}
