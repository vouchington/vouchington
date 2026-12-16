import {
  CLASSIFIER_SLOT_LIMIT_REACHED,
  CLASSIFIER_SLOT_PAUSED,
} from '@modules/on-error/error-codes'
import { moderatorEvalsEnabled } from '@services/evals/moderator-evals-config'
import type { Context } from '@jongleberry/api-server'
import {
  claimCommunityClassifierSlot,
  getCommunityClassifierSlotView,
  releaseCommunityClassifierSlot,
} from '@services/classifiers'
import { loadCommunityWithViewer } from '@services/communities'
import { currentUserCanManageCommunityAiAgents } from '@services/moderation'
import { assertNotSuspended } from '@services/users'
import type { PrivateUser } from '@services/users/types'
import app from '../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'

async function loadSlotCommunity(ctx: Context, currentUser: PrivateUser) {
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)
  ctx.assert(
    currentUserCanManageCommunityAiAgents(currentUser, community, membership),
    403,
    'Forbidden',
  )
  if (community.archived_at) return null
  // Platform administrators can open moderation settings, but only community moderators can sponsor.
  if (membership?.role !== 'owner' && membership?.role !== 'moderator') return null
  return community.id
}

function assertSlotWrite(
  ctx: Context,
  result: Awaited<ReturnType<typeof claimCommunityClassifierSlot>>,
) {
  ctx.assert(result !== 'disabled', 404, 'Not found')
  ctx.assert(result !== 'forbidden', 403, 'Forbidden')
  if (result === 'paused')
    ctx.throw(
      409,
      'You already have a slot here. It’s paused. Free up enough slots or upgrade your plan to resume.',
      CLASSIFIER_SLOT_PAUSED,
    )
  if (result === 'limit')
    ctx.throw(
      409,
      'Classifier slot limit reached. Release a slot before claiming another.',
      CLASSIFIER_SLOT_LIMIT_REACHED,
    )
  ctx.assert(result === 'ok', 409, 'Classifier slot unavailable')
}

app
  .route('/api/v1/communities/:idOrSlug/classifier-slot')
  .get(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/classifier-slot')
    const communityId = await loadSlotCommunity(ctx, currentUser)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/classifier-slot', {
      path: ctx.params,
    })
    ctx.json({
      ...(communityId && moderatorEvalsEnabled() ? { personal_evals_enabled: true } : {}),
      classifier_slot: communityId
        ? await getCommunityClassifierSlotView(currentUser.id, communityId)
        : null,
    })
  })
  .put(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'PUT:/api/v1/communities/:idOrSlug/classifier-slot')
    assertNotSuspended(currentUser)
    const communityId = await loadSlotCommunity(ctx, currentUser)
    ctx.assert(communityId, 403, 'Forbidden')
    const body = await parseJsonBody<{ from_community_slug?: string }>(ctx)
    validateRequestContract(ctx, 'PUT:/api/v1/communities/:idOrSlug/classifier-slot', {
      path: ctx.params,
      body,
    })
    assertSlotWrite(
      ctx,
      await claimCommunityClassifierSlot(currentUser.id, communityId, body.from_community_slug),
    )
    ctx.json({ classifier_slot: await getCommunityClassifierSlotView(currentUser.id, communityId) })
  })
  .delete(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'DELETE:/api/v1/communities/:idOrSlug/classifier-slot',
    )
    assertNotSuspended(currentUser)
    const communityId = await loadSlotCommunity(ctx, currentUser)
    ctx.assert(communityId, 403, 'Forbidden')
    validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/classifier-slot', {
      path: ctx.params,
    })
    assertSlotWrite(ctx, await releaseCommunityClassifierSlot(currentUser.id, communityId))
    ctx.json({ classifier_slot: await getCommunityClassifierSlotView(currentUser.id, communityId) })
  })
