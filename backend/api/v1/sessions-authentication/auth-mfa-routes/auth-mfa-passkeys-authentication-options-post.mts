import type { Context } from '@jongleberry/api-server'
import { LOGIN_ATTEMPT_EXPIRED } from '@modules/on-error/error-codes'
import { peekLoginAttempt } from '@services/mfa'
import { getExpectedOrigin } from '@modules/api-utils'
import { getPasskeyAuthenticationOptions } from '@services/passkeys'
import app from '../../../app.mts'
import { parseJsonBody, validateRequestContract } from '../../../response-helpers.mts'

app.route('/api/v1/auth/mfa/passkeys/authentication/options').post(async (ctx: Context) => {
  await ctx.applyRouteRateLimit('POST:/api/v1/auth/mfa/passkeys/authentication/options')

  const body = (await parseJsonBody(ctx, '100kb')) as { login_attempt_id?: string }
  validateRequestContract(ctx, 'POST:/api/v1/auth/mfa/passkeys/authentication/options', { body })
  ctx.assert(body.login_attempt_id, 422, 'login_attempt_id is required')

  const attempt = await peekLoginAttempt(body.login_attempt_id)
  if (!attempt) ctx.throw(401, 'Login attempt expired or invalid', LOGIN_ATTEMPT_EXPIRED)

  const options = await getPasskeyAuthenticationOptions(
    attempt.userId,
    attempt.deviceId,
    getExpectedOrigin(ctx.req),
  )
  ctx.json({ options })
})
