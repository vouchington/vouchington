import type { Context } from '@jongleberry/api-server'
import { confirmCheckout } from '@services/stripe-event-processing/confirm-checkout'
import { assertNotSuspended } from '@services/users'
import app from '../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'

type ConfirmCheckoutRequest = { flow: 'membership' | 'identity'; session_id: string }

app.route('/api/v1/my/checkout-confirmation').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/checkout-confirmation')
  assertNotSuspended(currentUser)
  const body = await parseJsonBody<ConfirmCheckoutRequest>(ctx, '1kb')
  validateRequestContract(ctx, 'POST:/api/v1/my/checkout-confirmation', { body })
  ctx.json(await confirmCheckout(currentUser.id, body.flow, body.session_id))
})
