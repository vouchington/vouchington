import type { Context } from '@jongleberry/api-server'
import { loadCommunityWithViewer } from '@services/communities'
import {
  currentUserCanManageCommunityPrompts,
  deleteCommunityAgentPrompt,
  getCommunityAgentPrompt,
  updateCommunityAgentPrompt,
} from '@services/community-agent-prompts'
import app from '../../../app.mts'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../../response-helpers.mts'

import { getCommunityOrThrow } from './shared.mts'

app
  .route('/api/v1/communities/:idOrSlug/agent-prompts/:promptId')
  .get(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/agent-prompts/:promptId',
    )

    const { idOrSlug, promptId } = ctx.params as { idOrSlug: string; promptId: string }
    const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)

    ctx.assert(
      currentUserCanManageCommunityPrompts(currentUser, community, membership),
      403,
      'Forbidden',
    )
    validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/agent-prompts/:promptId', {
      path: ctx.params,
    })
    validateUUIDParam(ctx, 'promptId')

    const prompt = await getCommunityAgentPrompt(promptId)
    ctx.assert(prompt, 404, 'Prompt not found')
    ctx.assert(prompt.community_id === community.id, 404, 'Prompt not found')

    ctx.json({
      community_agent_prompt: { ...prompt, can_edit_text: prompt.created_by_id === currentUser.id },
    })
  })
  .patch(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'PATCH:/api/v1/communities/:idOrSlug/agent-prompts/:promptId',
    )

    const { idOrSlug, promptId } = ctx.params as { idOrSlug: string; promptId: string }
    const community = await getCommunityOrThrow(ctx, idOrSlug)
    validateUUIDParam(ctx, 'promptId')

    const prompt = await getCommunityAgentPrompt(promptId)
    ctx.assert(prompt, 404, 'Prompt not found')
    ctx.assert(prompt.community_id === community.id, 404, 'Prompt not found')

    const body = (await parseJsonBody(ctx, '1mb')) as {
      automod_action?: import('@voucha/types').CommunityAutomodAction
      prompt?: string
    }
    validateRequestContract(ctx, 'PATCH:/api/v1/communities/:idOrSlug/agent-prompts/:promptId', {
      path: ctx.params,
      body,
    })

    const updated = await updateCommunityAgentPrompt(currentUser, prompt, {
      automod_action: body.automod_action,
      prompt: body.prompt,
    })

    ctx.json({
      community_agent_prompt: {
        ...updated,
        can_edit_text: updated.created_by_id === currentUser.id,
      },
    })
  })
  .delete(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'DELETE:/api/v1/communities/:idOrSlug/agent-prompts/:promptId',
    )

    const { idOrSlug, promptId } = ctx.params as { idOrSlug: string; promptId: string }
    const community = await getCommunityOrThrow(ctx, idOrSlug)
    validateUUIDParam(ctx, 'promptId')

    const prompt = await getCommunityAgentPrompt(promptId)
    ctx.assert(prompt, 404, 'Prompt not found')
    ctx.assert(prompt.community_id === community.id, 404, 'Prompt not found')
    validateRequestContract(ctx, 'DELETE:/api/v1/communities/:idOrSlug/agent-prompts/:promptId', {
      path: ctx.params,
    })

    await deleteCommunityAgentPrompt(currentUser, prompt)

    ctx.setStatus(204)
  })
