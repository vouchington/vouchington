import type { Context } from '@jongleberry/api-server'
import { loadCommunityWithViewer } from '@services/communities'
import {
  createCommunityAgentPrompt,
  currentUserCanManageCommunityPrompts,
} from '@services/community-agent-prompts'
import app from '../../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../../response-helpers.mts'

app.route('/api/v1/communities/:idOrSlug/agent-prompts').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/agent-prompts')

  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id, {
    readOnly: false,
  })

  ctx.assert(
    currentUserCanManageCommunityPrompts(currentUser, community, membership),
    403,
    'Forbidden',
  )

  const body = (await parseJsonBody(ctx, '1mb')) as {
    automod_action?: import('@voucha/types').CommunityAutomodAction

    prompt: string
    model_name?: string
    model_provider?: string
  }
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/agent-prompts', {
    path: ctx.params,
    body,
  })
  ctx.assert(typeof body.prompt === 'string' && body.prompt, 422, 'prompt is required')

  const prompt = await createCommunityAgentPrompt(currentUser.id, community.id, {
    automod_action: body.automod_action,
    prompt: body.prompt,
    modelName: body.model_name,
    modelProvider: body.model_provider,
  })

  ctx.setStatus(201)
  ctx.json({
    community_agent_prompt: { ...prompt, can_edit_text: prompt.created_by_id === currentUser.id },
  })
})
