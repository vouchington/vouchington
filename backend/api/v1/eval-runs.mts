import app from '../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  requireAuth,
  validateRequestContract,
  parseJsonBody,
  validateUUIDParam,
} from '../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { listEvalRuns } from '@services/evals'
import { evalRunDetail, evalRunThresholds } from '@services/evals/results'
import { applyEvalRunThreshold, promoteEvalPrompt, requestEvalRun } from '@services/eval-runner'
app.route('/api/v1/evals/:setId/runs').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/evals/:setId/runs')
  ctx.set('Cache-Control', 'private, no-store')

  validateRequestContract(ctx, 'GET:/api/v1/evals/:setId/runs', {
    path: ctx.params,
    query: ctx.query,
  })
  const setId = validateUUIDParam(ctx, 'setId')
  const before = ctx.query.before as string | undefined
  const page = await listEvalRuns(user, setId, { before })
  ctx.json({
    page_info: {
      start_cursor: page.results[0]?.id ?? null,
      has_next_page: page.has_next_page,
      end_cursor: page.next_cursor,
    },
    results: page.results.map(
      ({ id, created_at, status, verdict, attempts_per_arm, arms, judge_model }) => ({
        id,
        created_at,
        status,
        verdict,
        judge_model,
        attempts_per_arm,
        arms: arms.map(({ model, prompt_version_id, is_production_equivalent }) => ({
          model,
          prompt_version_id,
          is_production_equivalent,
        })),
      }),
    ),
  })
})
app.route('/api/v1/evals/:setId/runs').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/evals/:setId/runs')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<{
    promptVersionIds: string[]
    pilotCaseId?: string
    byoKeyId?: string
  }>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/evals/:setId/runs', { path: ctx.params, body })
  const setId = validateUUIDParam(ctx, 'setId')

  ctx.json({
    id: await requestEvalRun(user, {
      evalSetId: setId,
      promptVersionIds: body.promptVersionIds,
      measureComparison: body.promptVersionIds.length > 1,
      ...(body.byoKeyId ? { byoKeyId: body.byoKeyId } : {}),
      ...(body.pilotCaseId ? { pilotCaseId: body.pilotCaseId } : { attempts: 3 }),
    }),
  })
})
app.route('/api/v1/evals/:setId/runs/:runId').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/evals/:setId/runs/:runId')
  ctx.set('Cache-Control', 'private, no-store')

  validateRequestContract(ctx, 'GET:/api/v1/evals/:setId/runs/:runId', { path: ctx.params })
  const setId = validateUUIDParam(ctx, 'setId')
  const runId = validateUUIDParam(ctx, 'runId')

  ctx.json(await evalRunDetail(user, setId, runId))
})
app.route('/api/v1/evals/:setId/runs/:runId/:promptId/thresholds').get(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'GET:/api/v1/evals/:setId/runs/:runId/:promptId/thresholds')
  ctx.set('Cache-Control', 'private, no-store')

  validateRequestContract(ctx, 'GET:/api/v1/evals/:setId/runs/:runId/:promptId/thresholds', {
    path: ctx.params,
    query: ctx.query,
  })
  const setId = validateUUIDParam(ctx, 'setId')
  const runId = validateUUIDParam(ctx, 'runId')
  const promptId = validateUUIDParam(ctx, 'promptId')
  const candidateId = ctx.query.candidateId as string | undefined

  ctx.json(await evalRunThresholds(user, setId, runId, promptId, candidateId))
})
app.route('/api/v1/evals/:setId/runs/:runId/:promptId/promote').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/evals/:setId/runs/:runId/:promptId/promote')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)

  validateRequestContract(ctx, 'POST:/api/v1/evals/:setId/runs/:runId/:promptId/promote', {
    path: ctx.params,
  })
  const setId = validateUUIDParam(ctx, 'setId')
  const runId = validateUUIDParam(ctx, 'runId')
  const promptId = validateUUIDParam(ctx, 'promptId')

  await promoteEvalPrompt(user, setId, runId, promptId)
  ctx.json({ ok: true })
})
app.route('/api/v1/evals/:setId/runs/:runId/:promptId/thresholds').post(async (ctx: Context) => {
  const user = await requireAuth(ctx, 'POST:/api/v1/evals/:setId/runs/:runId/:promptId/thresholds')
  ctx.set('Cache-Control', 'private, no-store')
  assertNotSuspended(user)
  const body = await parseJsonBody<{ candidateId: string }>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/evals/:setId/runs/:runId/:promptId/thresholds', {
    path: ctx.params,
    body,
  })
  const setId = validateUUIDParam(ctx, 'setId')
  const runId = validateUUIDParam(ctx, 'runId')
  const promptId = validateUUIDParam(ctx, 'promptId')

  ctx.json(await applyEvalRunThreshold(user, setId, runId, promptId, body.candidateId))
})
