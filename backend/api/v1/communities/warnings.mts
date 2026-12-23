import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { loadCommunityForModerator, getCommunityOrThrow } from '@services/communities'
import { isAdminUser, isModerationStaff } from '@services/users'
import {
  parseCreateUserWarningInput,
  createUserWarning,
  resolveWarningTarget,
  maskIssuedUserWarning,
} from '@services/user-warnings'
import { communityModeratorRestrictedActorId } from '@services/moderation-reports/community-helpers'
import { assertActorNotModeratorOfReport } from '@services/moderation-reports/resolution-context'
import { isModerationReportInCommunityScope } from '@services/moderation-reports'

// POST /api/v1/communities/:idOrSlug/warnings — issue a community-scoped warning
app.route('/api/v1/communities/:idOrSlug/warnings').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/warnings')
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  // Site moderation staff can issue community warnings without community membership.
  const isStaff = isModerationStaff(currentUser)
  const { community } = isStaff
    ? { community: await getCommunityOrThrow(idOrSlug) }
    : await loadCommunityForModerator(currentUser, idOrSlug)
  const restrictedActorId = communityModeratorRestrictedActorId(currentUser)
  const body = await parseJsonBody<Record<string, unknown>>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/warnings', {
    path: ctx.params,
    body,
  })
  const request = parseCreateUserWarningInput({
    userId: body.userId,
    reason: body.reason,
    publicMessage: body.publicMessage,
    communityId: community.id,
    reportId: body.reportId,
    resolveReport: body.resolveReport,
  })

  // A linked report names the target and must belong to this community.
  const input = await resolveWarningTarget(request)
  if (input.reportId) {
    const inScope = await isModerationReportInCommunityScope(input.reportId, community.id)
    ctx.assert(inScope, 403, 'Report is not within this community')
    await assertActorNotModeratorOfReport(input.reportId, community.id, restrictedActorId)
  }

  // Create the warning first — if this fails, the report stays pending (retryable).
  // Resolving the report after creation means a warning always exists before the report
  // is marked 'actioned', avoiding the inverse failure where the report is resolved but
  // no warning was created.
  const warning = await createUserWarning(currentUser.id, input, { returnExistingForReport: true })

  if (input.reportId && input.resolveReport) {
    const { resolveModerationReport } = await import('@services/moderation-reports/resolve')
    await resolveModerationReport(input.reportId, {
      trainingEvidence: 'staff_or_user',
      communityId: community.id,
      restrictedActorId,
      status: 'actioned',
      resolvedById: currentUser.id,
    })
  }

  // Community moderators also never get the internal case reference or the warned user's ID.
  const masked = maskIssuedUserWarning(warning, currentUser)
  ctx.setStatus(201)
  ctx.json({
    warning: isAdminUser(currentUser) ? masked : { ...masked, user_id: null, case_id: null },
  })
})
