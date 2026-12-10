import type { Context } from '@jongleberry/api-server'
import { getCommunityOrThrow } from '@services/communities'
import { getReporterForCommunityReport } from '@services/moderation-reports'
import { assertNotSuspended, isModerationStaff } from '@services/users'
import { getPrivateUserByAny } from '@services/users/get'
import { findOrCreateDirectConversation } from '@services/messaging'
import { areUsersBlockedOrMutedEitherWay } from '@services/entity-relations/check-block-mute'
import app from '../../app.mts'
import { requireAuth, validateRequestContract, validateUUIDParam } from '../../response-helpers.mts'

app.route('/api/v1/communities/:idOrSlug/reports/:reportId/modmail').post(async (ctx: Context) => {
  ctx.assert(ctx.request.is('json'), 415, 'Invalid Content-Type')
  const currentUser = await requireAuth(
    ctx,
    'POST:/api/v1/communities/:idOrSlug/reports/:reportId/modmail',
  )
  assertNotSuspended(currentUser)
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const reportId = validateUUIDParam(ctx, 'reportId')
  ctx.assert(isModerationStaff(currentUser), 403, 'Forbidden')
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/reports/:reportId/modmail', {
    path: ctx.params,
  })
  const community = await getCommunityOrThrow(idOrSlug)
  const reporterUserId = await getReporterForCommunityReport(reportId, community.id)
  ctx.assert(reporterUserId, 404, 'Report not found in this community')
  ctx.assert(reporterUserId !== currentUser.id, 400, 'Cannot send a message to yourself')
  const reporterUser = await getPrivateUserByAny(reporterUserId)
  ctx.assert(reporterUser, 422, 'Reporter account has been deleted')
  ctx.assert(
    !(await areUsersBlockedOrMutedEitherWay(currentUser.id, reporterUserId)),
    422,
    'Cannot contact reporter: a block or mute exists between you',
  )
  // Create a private DM between the staff member and the reporter so community
  // moderators cannot discover the reporter's identity via the modmail inbox.
  const conversation = await findOrCreateDirectConversation(currentUser.id, reporterUserId)
  ctx.setStatus(201)
  ctx.json({ conversation })
})
