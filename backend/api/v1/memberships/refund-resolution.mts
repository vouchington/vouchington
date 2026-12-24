import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import { currentUserCanRefundMembership } from '@services/memberships/authorization'
import { closeAdministratorRefundOperation } from '@services/memberships'
import type { RefundClosureReason } from '@services/memberships/refund-reconciliation/types'
import { assertNotSuspended } from '@services/users'

type ResolveRefundOperationRequestBody = { reason: RefundClosureReason }

app
  .route('/api/v1/memberships/refund-operations/:operationId/resolution')
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/memberships/refund-operations/:operationId/resolution',
    )
    if (!currentUserCanRefundMembership(currentUser))
      ctx.throw(403, 'Administrator access required')
    assertNotSuspended(currentUser)
    const operationId = validateUUIDParam(ctx, 'operationId')
    const body = await parseJsonBody<ResolveRefundOperationRequestBody>(ctx)
    validateRequestContract(
      ctx,
      'POST:/api/v1/memberships/refund-operations/:operationId/resolution',
      { body, path: ctx.params },
    )
    await closeAdministratorRefundOperation({
      operationId,
      closedById: currentUser.id,
      reason: body.reason,
    })
    ctx.setStatus(204)
  })
