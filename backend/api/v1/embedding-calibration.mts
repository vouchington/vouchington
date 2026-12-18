import type { EvalActor } from '@services/evals/authorization'
import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, parseJsonBody, validateRequestContract } from '../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { calibration, type CalibrationAction } from '@services/evals/calibration'
import { updateDynamicConfigNamespace } from '@services/dynamic-config-admin'
import { getStoriesWorkLimit } from '@services/stories/work-limits'
import { calibrationCurve } from '@services/evals/calibration-curve'

async function report(actor: EvalActor, body: CalibrationAction) {
  const data = await calibration(actor, body)
  const limit =
    body.field === 'story_distance' ? getStoriesWorkLimit('cluster_candidate_limit') : 10
  return { ...data, ...calibrationCurve(body.field, data.rows, data.current, data.floor, limit) }
}

app.route('/api/v1/embedding-calibration').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/embedding-calibration')
  ctx.set('Cache-Control', 'private, no-store')
  validateRequestContract(ctx, 'GET:/api/v1/embedding-calibration', { query: ctx.query })
  const body = { field: ctx.query.field as CalibrationAction['field'] }
  const data = await report(user, { ...body, action: 'read' })

  ctx.json(data)
})

app.route('/api/v1/embedding-calibration/samples').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/embedding-calibration/samples')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Omit<CalibrationAction, 'action'>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/embedding-calibration/samples', { body })
  const data = await report(user, { ...body, action: 'sample' })

  ctx.json(data)
})

app.route('/api/v1/embedding-calibration/labels').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/embedding-calibration/labels')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Omit<CalibrationAction, 'action'>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/embedding-calibration/labels', { body })
  const data = await report(user, { ...body, action: 'label' })

  ctx.json(data)
})

app.route('/api/v1/embedding-calibration/applied-thresholds').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/embedding-calibration/applied-thresholds')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Omit<CalibrationAction, 'action'>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/embedding-calibration/applied-thresholds', { body })
  const data = await report(user, { ...body, action: 'apply' })
  const point = data.suggestion
  ctx.assert(
    data.setId && point && point.precision && point.recall && point.threshold === body.threshold,
    409,
    'Refresh the suggestion before applying',
  )
  const result = await updateDynamicConfigNamespace(
    user,
    'embedding-thresholds',
    { [body.field]: point.threshold },
    {
      setId: data.setId,
      size: data.size,
      predicted: point.predicted,
      relevant: point.relevant,
      precision: point.precision.rate,
      recall: point.recall.rate,
    },
  )
  ctx.assert(result, 403, 'Threshold update denied')
  data.current = point.threshold
  ctx.json(data)
})
