import type { Context } from '@jongleberry/api-server'
import { currentUserCanResolveModerationReport } from '@services/moderation-reports/authorization'
import { getPostProofDeadlineConfig } from '@services/posts/proof-deadline-config'
import { setPrivateNoStoreCacheHeaders } from '../../cache-headers.mts'
import { requestPostProof } from '@services/posts/proof-requests'
import app from '../../app.mts'
import {
  parseJsonBody,
  requireAuthAndRateLimit,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'

app.route('/api/v1/reports/:id/proof-request').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const user = await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'POST:/api/v1/reports/:id/proof-request',
  )
  const reportId = validateUUIDParam(ctx, 'id')
  const body = await parseJsonBody<{ deadline: string }>(ctx, '1kb')
  validateRequestContract(ctx, 'POST:/api/v1/reports/:id/proof-request', { path: ctx.params, body })
  await requestPostProof(user, reportId, new Date(body.deadline))
  ctx.setStatus(204)
})

app.route('/api/v1/reports/proof-deadline-settings').get(async (ctx: Context) => {
  setPrivateNoStoreCacheHeaders(ctx)
  await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'GET:/api/v1/reports/proof-deadline-settings',
  )
  validateRequestContract(ctx, 'GET:/api/v1/reports/proof-deadline-settings', {})
  ctx.json(getPostProofDeadlineConfig())
})
