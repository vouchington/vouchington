import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import { withPrimaryReads } from '@data-stores/psql'
import { rerunReportJudgement } from '@services/moderation-reports/rerun-judgement'
import { listModerationReportPage } from '@services/moderation-reports/list-page'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  requireAuthAndRateLimit,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import {
  currentUserCanResolveModerationReport,
  getModerationReportById,
  getModerationReportDetail,
  getReportJudgementRunResult,
  type ModerationReportResolutionStatus,
} from '@services/moderation-reports'
import { isModerationStaff } from '@services/users'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import {
  withNativeProofBreakdown,
  withNativeProofCluster,
  withNativeProofReason,
} from '@services/moderation-reports/native-proof-reason'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import {
  parseReportCursorQueryParams,
  parseReportListFilters,
  reportsFilterQuery,
  reportsPaginationParser,
} from '../../report-pagination-helpers.mts'
import './reports-create.mts'
import './proof-request.mts'

type ResolveModerationReportRequest = { status: ModerationReportResolutionStatus }

app.route('/api/v1/reports').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/reports', reportsPaginationParser, reportsFilterQuery)
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    user => user !== null,
    'GET:/api/v1/reports',
  )

  // `status` and `sort` fall back to their defaults instead of failing, and the parsers keep their
  // own 400/422 answers, so the contract below checks the settled values.
  const cursorQuery = parseReportCursorQueryParams(ctx, ctx.query)
  const { limit } = parseRuntimePagination(reportsPaginationParser, ctx.query)
  const { after, before } = cursorQuery

  const isStaff = isModerationStaff(currentUser)
  const mine = String(ctx.query.mine) === 'true'
  const { status, sort } = parseReportListFilters(ctx.query, isStaff && !mine)
  const clusterParam = ctx.query.cluster
  const aboutCommunityModerator = String(ctx.query.about_community_moderator) === 'true'
  ctx.assert(
    !aboutCommunityModerator || (isStaff && !mine && clusterParam),
    422,
    'about_community_moderator requires staff and cluster=entity',
  )
  validateRequestContract(ctx, 'GET:/api/v1/reports', {
    query: {
      limit,
      status,
      sort,
      ...(mine && { mine: true }),
      ...(clusterParam !== undefined && { cluster: clusterParam }),
      ...(aboutCommunityModerator && { about_community_moderator: true }),
      ...(after !== undefined && { after }),
      ...(before !== undefined && { before }),
    },
  })

  const options = { limit, after, before, status, sort }
  const native = isNativeClientTransportRequest(ctx.req)
  if (clusterParam) {
    ctx.assert(isStaff, 403, 'Forbidden')
    ctx.assert(!mine, 422, 'mine cannot be combined with cluster')
    ctx.assert(status !== 'all', 422, 'status=all cannot be combined with cluster=entity')
    const page = await withPrimaryReads(() =>
      listModerationReportPage('staff', currentUser!, {
        ...options,
        status,
        cluster: 'entity',
        aboutCommunityModerator,
      }),
    )
    ctx.json(
      apiResponse(
        'GET:/api/v1/reports#clustered',
        native
          ? {
              ...page,
              results: page.results.map(withNativeProofCluster),
              duplicate_clusters: page.duplicate_clusters.map(duplicate => ({
                ...duplicate,
                reason_breakdown: withNativeProofBreakdown(duplicate.reason_breakdown),
                clusters: duplicate.clusters.map(withNativeProofCluster),
              })),
            }
          : page,
      ),
    )
  } else if (isStaff && !mine) {
    const page = await withPrimaryReads(() =>
      listModerationReportPage('staff', currentUser!, options),
    )
    ctx.json(
      apiResponse(
        'GET:/api/v1/reports#staff',
        native ? { ...page, results: page.results.map(withNativeProofReason) } : page,
      ),
    )
  } else {
    const page = await listModerationReportPage('member', currentUser.id, options)
    ctx.json(
      apiResponse(
        'GET:/api/v1/reports#member',
        native ? { ...page, results: page.results.map(withNativeProofReason) } : page,
      ),
    )
  }
})

app.route('/api/v1/reports/:id').get(async (ctx: Context) => {
  await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'GET:/api/v1/reports/:id',
  )
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'GET:/api/v1/reports/:id', { path: ctx.params })
  const detail = await getModerationReportDetail(id)
  ctx.assert(detail, 404, 'Report not found')
  ctx.json(
    apiResponse(
      'GET:/api/v1/reports/:id',
      isNativeClientTransportRequest(ctx.req)
        ? { ...detail, report: withNativeProofReason(detail.report) }
        : detail,
    ),
  )
})

app.route('/api/v1/reports/:id').patch(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'PATCH:/api/v1/reports/:id',
  )
  const id = validateUUIDParam(ctx, 'id')
  const body = await parseJsonBody<ResolveModerationReportRequest>(ctx)
  validateRequestContract(ctx, 'PATCH:/api/v1/reports/:id', { body, path: ctx.params })

  const { resolveModerationReport } = await import('@services/moderation-reports/resolve')
  const report = await resolveModerationReport(id, {
    status: body.status,
    trainingEvidence: 'staff_or_user',
    resolvedById: currentUser.id,
  })

  ctx.json({
    report: isNativeClientTransportRequest(ctx.req) ? withNativeProofReason(report) : report,
  })
})

app.route('/api/v1/reports/:id/judgements').post(async (ctx: Context) => {
  const currentUser = await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'POST:/api/v1/reports/:id/judgements',
  )
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'POST:/api/v1/reports/:id/judgements', { path: ctx.params })

  const runId = await rerunReportJudgement(currentUser.id, id)

  ctx.setStatus(202)
  ctx.json({ queued: true, rerun_by_id: currentUser.id, run_id: runId })
})

app.route('/api/v1/reports/:id/judgements/:runId').get(async (ctx: Context) => {
  await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'GET:/api/v1/reports/:id/judgements/:runId',
  )
  const id = validateUUIDParam(ctx, 'id')
  const runId = validateUUIDParam(ctx, 'runId')
  validateRequestContract(ctx, 'GET:/api/v1/reports/:id/judgements/:runId', { path: ctx.params })
  const report = await getModerationReportById(id, { primary: true })
  ctx.assert(report, 404, 'Report not found')
  const result = await withPrimaryReads(() => getReportJudgementRunResult(id, runId))
  ctx.assert(result, 404, 'Run not found')
  ctx.json(result)
})
