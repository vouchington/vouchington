import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, validateRequestContract, validateUUIDParam } from '../../response-helpers.mts'
import { loadCommunityForModerator, getCommunityOrThrow } from '@services/communities'
import { assertNotSuspended, isModerationStaff } from '@services/users'
import { assertLiveModInternalReader, openModInternalThread } from '@services/moderation-threads'
import { communityModeratorRestrictedActorId } from '@services/moderation-reports/community-helpers'

app
  .route('/api/v1/communities/:idOrSlug/reports/:reportId/mod-internal-thread')
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/reports/:reportId/mod-internal-thread',
    )
    assertNotSuspended(currentUser)
    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const reportId = validateUUIDParam(ctx, 'reportId')
    const isStaff = isModerationStaff(currentUser)
    const community = isStaff
      ? await getCommunityOrThrow(idOrSlug)
      : (await loadCommunityForModerator(currentUser, idOrSlug)).community
    if (!isStaff) await assertLiveModInternalReader(currentUser.id, community.id)
    validateRequestContract(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/reports/:reportId/mod-internal-thread',
      { path: ctx.params },
    )

    const conversation = await openModInternalThread(currentUser.id, {
      communityId: community.id,
      reportId,
      restrictedActorId: communityModeratorRestrictedActorId(currentUser),
    })

    ctx.json({ conversation })
  })
