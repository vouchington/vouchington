import onError from '@modules/on-error'
import { listOpenAdministratorRefunds } from '@services/memberships/refund-reconciliation/close'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { defineQueryContract, queryUuid } from '@vouchington/pagination'
import { currentUserCanRefundMembership } from '@services/memberships/authorization'
import {
  getRefundPanelMembership,
  listRefundableCharges,
} from '@services/memberships/refund-stripe-operations'
import { listSubscriptionInvoicesOperation } from '@modules/stripe/operations'

const refundableChargesQuery = defineQueryContract({
  user_id: queryUuid({ description: 'The member whose refundable charges are listed.' }),
})

app.route('/api/v1/memberships/refundable-charges').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/memberships/refundable-charges', refundableChargesQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/memberships/refundable-charges')

  if (!currentUserCanRefundMembership(currentUser)) {
    ctx.throw(403, 'Administrator access required')
  }

  // A missing or repeated user_id stays a 400; a malformed id is the contract's 422.
  const userId = ctx.query.user_id
  ctx.assert(userId && typeof userId === 'string', 400, 'Missing user_id')
  validateRequestContract(ctx, 'GET:/api/v1/memberships/refundable-charges', {
    query: { user_id: userId },
  })

  const membership = await getRefundPanelMembership(userId)
  const [operations, charges] = membership
    ? await Promise.all([
        listOpenAdministratorRefunds(userId),
        listRefundableCharges(membership.sourceId, {
          listSubscriptionInvoices: listSubscriptionInvoicesOperation,
        }).catch((err: unknown) => {
          onError(new Error('Failed to list refundable charges', { cause: err }))
          return null
        }),
      ])
    : [[], []]
  ctx.json(
    apiResponse('GET:/api/v1/memberships/refundable-charges', {
      operations,
      charges: charges ?? [],
      ...(charges === null && { charges_error_code: 'REFUND_CHARGES_UNAVAILABLE' as const }),
    }),
  )
})
