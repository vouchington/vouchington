import { listReviewDisputePage } from '@services/review-disputes/list-page'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import type { ApiUuidContract } from '../../request-contract-types.mts'
import { verifyCaptchaOrAttestation } from '@services/captcha'
import {
  parseCreateReviewDisputeInput,
  createReviewDispute,
  getReviewDisputeById,
  getReviewDisputeByIdFromPrimary,
  redactReviewDispute,
  listRedactedReviewDisputes,
  REVIEW_DISPUTE_STATUSES,
  type ReviewDisputeReason,
} from '@services/review-disputes'
import { isModerationStaff } from '@services/users'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import {
  defineQueryContract,
  queryBoolean,
  queryEnum,
  queryInteger,
  queryString,
} from '@vouchington/pagination'
import { parseAndValidateCaseListQuery } from '../../case-list-query-helpers.mts'
import { filterReviewDisputePostContentForViewer } from '@services/posts/filter-review-dispute-post-content'
import './disputes-staff.mts'

type CreateReviewDisputeRequest = {
  post_id: ApiUuidContract
  topic_id?: ApiUuidContract
  reason: ReviewDisputeReason
  claim_text: string
  cf_turnstile_response?: string
}

const disputesQuery = defineQueryContract({
  status: queryEnum(REVIEW_DISPUTE_STATUSES, {
    description:
      'Omit status for all your disputes, including decisions from the last 24 months. The staff queue defaults to pending unless mine=true. Unknown values use pending.',
  }),
  mine: queryBoolean({ description: 'Only disputes the caller filed.' }),
  limit: queryInteger({ minimum: 1, maximum: 100, default: 25 }),
  after: queryString(),
})
const disputeDetailQuery = defineQueryContract({
  consistency: queryEnum(['primary'], {
    description: 'Staff can request an authoritative read from the primary database.',
  }),
})

// POST /api/v1/disputes — file a review dispute
app.route('/api/v1/disputes').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/disputes')

  const body = (await parseJsonBody(ctx, '1mb')) as CreateReviewDisputeRequest
  validateRequestContract(ctx, 'POST:/api/v1/disputes', { body })
  await verifyCaptchaOrAttestation(ctx, body, { actionTag: 'disputes.create' })

  const input = parseCreateReviewDisputeInput(body)
  const { dispute, isDuplicate } = await createReviewDispute(currentUser, input)

  ctx.setStatus(isDuplicate ? 200 : 201)
  const [viewerDispute] = await filterReviewDisputePostContentForViewer(currentUser, [dispute])
  ctx.json({ dispute: redactReviewDispute(viewerDispute!), isDuplicate })
})

// GET /api/v1/disputes — list disputes (staff: full, member: redacted)
app.route('/api/v1/disputes').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/disputes', disputesQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/disputes')

  const { status, limit, after, mine } = parseAndValidateCaseListQuery(
    ctx,
    'GET:/api/v1/disputes',
    REVIEW_DISPUTE_STATUSES,
  )

  const isStaff = isModerationStaff(currentUser)
  const { disputes, page_info } = await listReviewDisputePage({
    status: ctx.query.status === undefined ? undefined : status,
    limit,
    ...(isStaff
      ? { audience: 'staff' as const, disputantUserId: mine ? currentUser.id : undefined }
      : { audience: 'member' as const, disputantUserId: currentUser.id }),
    after,
  })
  const viewerDisputes = await filterReviewDisputePostContentForViewer(currentUser, disputes)
  if (isStaff) {
    ctx.json(apiResponse('GET:/api/v1/disputes#staff', { disputes: viewerDisputes, page_info }))
    return
  }

  ctx.json(
    apiResponse('GET:/api/v1/disputes#member', {
      disputes: listRedactedReviewDisputes(viewerDisputes),
      page_info,
    }),
  )
})

// GET /api/v1/disputes/:id — get a single dispute
app.route('/api/v1/disputes/:id').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/disputes/:id', disputeDetailQuery)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/disputes/:id')
  const id = validateUUIDParam(ctx, 'id')
  validateRequestContract(ctx, 'GET:/api/v1/disputes/:id', { path: ctx.params, query: ctx.query })

  const isStaff = isModerationStaff(currentUser)
  const dispute = await (isStaff && ctx.query.consistency === 'primary'
    ? getReviewDisputeByIdFromPrimary(id, { viewer: currentUser })
    : getReviewDisputeById(id, currentUser))
  ctx.assert(
    dispute && (isStaff || dispute.disputant_user_id === currentUser.id),
    404,
    'Dispute not found',
  )
  const [viewerDispute] = await filterReviewDisputePostContentForViewer(currentUser, [dispute])

  if (isStaff) {
    ctx.json(apiResponse('GET:/api/v1/disputes/:id#staff', { dispute: viewerDispute! }))
    return
  }

  ctx.json(
    apiResponse('GET:/api/v1/disputes/:id#member', {
      dispute: redactReviewDispute(viewerDispute!),
    }),
  )
})
