import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, parseJsonBody, validateRequestContract } from '../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { calibration, type CalibrationAction } from '@services/evals/calibration'

app.route('/api/v1/embedding-calibration').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/embedding-calibration')
  ctx.set('Cache-Control', 'private, no-store')
  validateRequestContract(ctx, 'GET:/api/v1/embedding-calibration', { query: ctx.query })
  const body = { field: ctx.query.field as CalibrationAction['field'] }
  const data = await calibration(user.id, { ...body, action: 'read' })

  ctx.json(data)
})

app.route('/api/v1/embedding-calibration/samples').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/embedding-calibration/samples')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Omit<CalibrationAction, 'action'>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/embedding-calibration/samples', { body })
  const data = await calibration(user.id, { ...body, action: 'sample' })

  ctx.json(data)
})

app.route('/api/v1/embedding-calibration/labels').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/embedding-calibration/labels')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Omit<CalibrationAction, 'action'>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/embedding-calibration/labels', { body })
  const data = await calibration(user.id, { ...body, action: 'label' })

  ctx.json(data)
})
