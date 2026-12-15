import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  requireAuth,
  validateRequestContract,
  parseJsonBody,
  validateUUIDParam,
} from '../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { listEvalCases, addEvalCase } from '@services/evals'
import {
  archiveEvalSet,
  updateEvalCase,
  archiveEvalCase,
  createClassifierSet,
  listEvalSets,
} from '@services/evals/management'
import { updateEvalSetPrecisionFloor } from '@services/evals/precision-floor'
app.route('/api/v1/evals').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/evals')
  ctx.set('Cache-Control', 'private, no-store')

  validateRequestContract(ctx, 'GET:/api/v1/evals', { query: ctx.query })

  const before = ctx.query.before as string | undefined
  const { has_next_page, next_cursor, ...sets } = await listEvalSets(
    user.id,
    (ctx.query.communityId as string | undefined) ?? null,
    before,
  )
  ctx.json({
    ...sets,
    page_info: {
      has_next_page,
      start_cursor: sets.results[0]?.id ?? null,
      end_cursor: next_cursor,
    },
    can_write: !user.suspended_at,
  })
})
app.route('/api/v1/evals').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/evals')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<{ classifier: string; communityId?: string }>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/evals', { body })

  ctx.json({ id: await createClassifierSet(user.id, body.communityId ?? null, body.classifier) })
})
app.route('/api/v1/evals/:setId').patch(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'PATCH:/api/v1/evals/:setId')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<{ floor: number }>(ctx)
  validateRequestContract(ctx, 'PATCH:/api/v1/evals/:setId', { path: ctx.params, body })
  const setId = validateUUIDParam(ctx, 'setId')

  await updateEvalSetPrecisionFloor(user.id, setId, body.floor)
  ctx.json({ ok: true })
})
app.route('/api/v1/evals/:setId').delete(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'DELETE:/api/v1/evals/:setId')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)

  validateRequestContract(ctx, 'DELETE:/api/v1/evals/:setId', { path: ctx.params })
  const setId = validateUUIDParam(ctx, 'setId')

  await archiveEvalSet(user.id, setId)
  ctx.json({ ok: true })
})
app.route('/api/v1/evals/:setId/cases').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/evals/:setId/cases')
  ctx.set('Cache-Control', 'private, no-store')

  validateRequestContract(ctx, 'GET:/api/v1/evals/:setId/cases', {
    path: ctx.params,
    query: ctx.query,
  })
  const setId = validateUUIDParam(ctx, 'setId')
  const before = ctx.query.before as string | undefined
  const { results, has_next_page, next_cursor } = await listEvalCases(user.id, setId, { before })
  ctx.json({
    results,
    page_info: { has_next_page, start_cursor: results[0]?.id ?? null, end_cursor: next_cursor },
  })
})
app.route('/api/v1/evals/:setId/cases').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/evals/:setId/cases')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Omit<Parameters<typeof addEvalCase>[1], 'evalSetId'>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/evals/:setId/cases', { path: ctx.params, body })
  const setId = validateUUIDParam(ctx, 'setId')

  const candidates = body.candidates ?? []
  const keys = new Set(candidates.map(c => c.key))
  ctx.assert(
    keys.size === candidates.length &&
      candidates.every(
        c => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(c.key) && (c.body.trim() || c.title.trim()),
      ),
    422,
    'Provide distinct candidate keys and nonempty questions',
  )
  ctx.json({ id: await addEvalCase(user.id, { ...body, evalSetId: setId }) })
})
app.route('/api/v1/evals/:setId/cases/:caseId').patch(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'PATCH:/api/v1/evals/:setId/cases/:caseId')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<Parameters<typeof updateEvalCase>[3]>(ctx)
  validateRequestContract(ctx, 'PATCH:/api/v1/evals/:setId/cases/:caseId', {
    path: ctx.params,
    body,
  })
  const setId = validateUUIDParam(ctx, 'setId')
  const caseId = validateUUIDParam(ctx, 'caseId')

  await updateEvalCase(user.id, setId, caseId, body)
  ctx.json({ ok: true })
})
app.route('/api/v1/evals/:setId/cases/:caseId').delete(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'DELETE:/api/v1/evals/:setId/cases/:caseId')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)

  validateRequestContract(ctx, 'DELETE:/api/v1/evals/:setId/cases/:caseId', { path: ctx.params })
  const setId = validateUUIDParam(ctx, 'setId')
  const caseId = validateUUIDParam(ctx, 'caseId')

  await archiveEvalCase(user.id, setId, caseId)
  ctx.json({ ok: true })
})
