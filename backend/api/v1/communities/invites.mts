import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { communityPageQuery, communityPageQueryInput } from './query-contracts-helpers.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import {
  loadCommunityForModerator,
  loadCommunityWithViewer,
  searchInvites,
  createInvite,
  revokeInvite,
  redeemInviteCode,
  previewCommunityInvite,
  decideCommunityInvite,
  type CreateInviteInput,
} from '@services/communities'
import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { indexById } from '@modules/utils'

app
  .route('/api/v1/communities/:idOrSlug/invites')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/communities/:idOrSlug/invites', communityPageQuery)
    const currentUser = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/invites')

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const { community } = await loadCommunityForModerator(currentUser, idOrSlug)
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/invites', {
      path: ctx.params,
    })

    const limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
    const after = ctx.query.after as string | undefined
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/invites', {
      query: communityPageQueryInput(ctx.query),
    })

    const result = await searchInvites(community.id, { limit, after })

    const recipientIds = result.results.flatMap(invite =>
      invite.invited_user_id ? [invite.invited_user_id] : [],
    )
    const recipients = await getUserPublicByAnyCachedBatch([...new Set(recipientIds)])
    const searchResults = result.results.map(i => ({
      __entity_type: 'community_invite' as const,
      id: i.id,
    }))

    const output: Record<string, unknown> = {
      results: searchResults,
      page_info: result.page_info,
      community_invites: indexById(result.results),
      users: indexById(
        recipients.flatMap(user => (user ? [{ id: user.id, username: user.username }] : [])),
      ),
    }

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(output))
  })
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/invites')

    const { idOrSlug } = ctx.params as { idOrSlug: string }
    const loaded = await loadCommunityWithViewer(idOrSlug, currentUser.id)

    const body = (await parseJsonBody(ctx, '1mb')) as CreateInviteInput
    validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/invites', {
      path: ctx.params,
      body,
    })
    const invite = await createInvite(currentUser.id, loaded, body, currentUser)

    ctx.setStatus(201)
    ctx.json({ community_invite: invite })
  })

app.route('/api/v1/communities/:idOrSlug/invites/:id').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/communities/:idOrSlug/invites/:id')
  validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/invites/:id', {
    path: ctx.params,
  })

  const { id } = ctx.params as { idOrSlug: string; id: string }

  await revokeInvite(currentUser.id, id)

  ctx.setStatus(204)
})

app.route('/api/v1/communities/invite-redemptions').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/invite-redemptions')

  const body = (await parseJsonBody(ctx, '1mb')) as { code: string }
  validateRequestContract(ctx, 'POST:/api/v1/communities/invite-redemptions', { body })
  ctx.assert(body.code, 422, 'code is required')

  const invite = await redeemInviteCode(currentUser.id, body.code)

  ctx.json({ community_invite: invite })
})

app.route('/api/v1/communities/invite-decisions').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/invite-decisions')
  const body = (await parseJsonBody(ctx, '1mb')) as {
    invitation_id: string
    decision: 'accept' | 'decline'
  }
  validateRequestContract(ctx, 'POST:/api/v1/communities/invite-decisions', { body })
  ctx.json(await decideCommunityInvite(currentUser.id, body.invitation_id, body.decision))
})

app.route('/api/v1/communities/invite-previews').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/invite-previews')
  const body = (await parseJsonBody(ctx, '1mb')) as { token: string }
  validateRequestContract(ctx, 'POST:/api/v1/communities/invite-previews', { body })
  ctx.json(await previewCommunityInvite(currentUser.id, body.token))
})
