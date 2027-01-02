import { removeReportedVouchNote } from '@services/moderation-reports/reported-note'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  requireAuthAndRateLimit,
  validateUUIDParam,
  parseJsonBody,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import type { ApiUuidContract } from '../../request-contract-types.mts'
import { verifyCaptchaOrAttestation } from '@services/captcha'
import {
  currentUserCanResolveModerationReport,
  createModerationReport,
  parseCreateModerationReportInput,
  type ModerationReportEntityType,
  type ModerationReportReason,
} from '@services/moderation-reports'
import { getRequestContentProvenance } from '@modules/request-client-info/content-provenance'
import { isNativeClientTransportRequest } from '@modules/request-client-info'
import { withNativeProofReason } from '@services/moderation-reports/native-proof-reason'

type CreateModerationReportRequest = {
  entityType: ModerationReportEntityType
  entityId: ApiUuidContract
  reason: ModerationReportReason
  note?: string | null
  deliveryId?: ApiUuidContract
  vouchNoteId?: ApiUuidContract
  cf_turnstile_response?: string
}

app.route('/api/v1/reports').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/reports')
  const provenance = getRequestContentProvenance()
  const body = (await parseJsonBody(ctx, '1mb')) as CreateModerationReportRequest
  validateRequestContract(ctx, 'POST:/api/v1/reports', { body })
  await verifyCaptchaOrAttestation(ctx, body, { actionTag: 'reports.create' })
  const input = parseCreateModerationReportInput({
    entityType: body.entityType,
    entityId: body.entityId,
    reason: body.reason,
    note: body.note,
    deliveryId: body.deliveryId,
    vouchNoteId: body.vouchNoteId,
  })
  const { report, isDuplicate } = await createModerationReport(currentUser, provenance, input)
  const { case_id: _caseId, ...reportResponse } = report
  ctx.setStatus(isDuplicate ? 200 : 201)
  ctx.json({
    report: isNativeClientTransportRequest(ctx.req)
      ? withNativeProofReason(reportResponse)
      : reportResponse,
    isDuplicate,
  })
})

app.route('/api/v1/reports/:id/vouch-note').delete(async (ctx: Context) => {
  const actor = await requireAuthAndRateLimit(
    ctx,
    currentUserCanResolveModerationReport,
    'DELETE:/api/v1/reports/:id/vouch-note',
  )
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'DELETE:/api/v1/reports/:id/vouch-note', { path: ctx.params })
  await removeReportedVouchNote(id, actor.id)
  ctx.setStatus(204)
})
