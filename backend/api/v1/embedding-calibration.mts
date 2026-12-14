import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, parseJsonBody, validateRequestContract } from '../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { calibration, type CalibrationAction } from '@services/evals/calibration'

app.route('/api/v1/embedding-calibration').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/embedding-calibration')
  ctx.set('Cache-Control', 'private, no-store')
  const body = await parseJsonBody<CalibrationAction>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/embedding-calibration', { body })
  if (body.action !== 'read') assertNotSuspended(user)
  const data = await calibration(user.id, body)
  ctx.json(data)
})
