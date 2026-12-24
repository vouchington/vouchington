import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { assertDailySpendCapNotBreached } from '@services/ai-usage'
import { currentUserCanModerateCommunity, loadCommunityWithViewer } from '@services/communities'
import {
  getCommunityAgentPrompt,
  getCommunityAgentPromptFalsePositiveEstimate,
  normalizeSimulationLimit,
  normalizeSimulationTimeWindow,
  searchCommunityAgentPromptSimulationPosts,
} from '@services/community-agent-prompts'
import { simulateCommunityPromptOnPosts } from '@agents/community-moderation'
import { createAutomodSimulationResults } from './automod-simulate-response.mts'

app.route('/api/v1/communities/:idOrSlug/automod/simulate').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities/:idOrSlug/automod/simulate')
  const { idOrSlug } = ctx.params as { idOrSlug: string }
  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)

  ctx.assert(currentUserCanModerateCommunity(currentUser, community, membership), 403, 'Forbidden')

  const body = (await parseJsonBody(ctx, '1mb')) as {
    prompt_id?: unknown
    prompt?: unknown
    time_window_hours?: unknown
    limit?: unknown
  }
  validateRequestContract(ctx, 'POST:/api/v1/communities/:idOrSlug/automod/simulate', {
    path: ctx.params,
    body,
  })
  ctx.assert(typeof body.prompt_id === 'string' && body.prompt_id, 422, 'prompt_id is required')
  if (body.prompt !== undefined) {
    ctx.assert(typeof body.prompt === 'string', 422, 'prompt must be a string')
    ctx.assert(body.prompt.trim().length > 0, 422, 'prompt must not be empty')
    ctx.assert(body.prompt.length <= 10000, 422, 'prompt must be 10,000 characters or fewer')
  }

  const prompt = await getCommunityAgentPrompt(body.prompt_id)
  ctx.assert(prompt, 404, 'Prompt not found')
  ctx.assert(prompt.community_id === community.id, 404, 'Prompt not found')

  let timeWindowHours: ReturnType<typeof normalizeSimulationTimeWindow>
  let limit: number
  try {
    timeWindowHours = normalizeSimulationTimeWindow(body.time_window_hours)
    limit = normalizeSimulationLimit(body.limit)
  } catch (err) {
    ctx.throw(422, err instanceof Error ? err.message : 'Invalid simulation options')
  }

  const promptOverride = typeof body.prompt === 'string' ? body.prompt : undefined
  const [posts, falsePositiveEstimate] = await Promise.all([
    searchCommunityAgentPromptSimulationPosts(community.id, { timeWindowHours, limit }),
    // An approved match is what an Approve rule is for, so it has no false-positive rate.
    promptOverride === undefined && prompt.automod_action !== 'approve'
      ? getCommunityAgentPromptFalsePositiveEstimate(community.id, prompt.id)
      : Promise.resolve(null),
  ])
  if (posts.length > 0) {
    const spendCapBreach = await assertDailySpendCapNotBreached('automod-simulate')
    ctx.assert(!spendCapBreach, 429, 'Daily AI spend cap reached, try again after UTC midnight')
  }

  // A cap breach after the pre-check (the sample is many calls) is a `SpendCapBreachError`,
  // which carries status 429 and so answers the same way.
  const simulationResults = await simulateCommunityPromptOnPosts(prompt, posts, { promptOverride })
  const results = createAutomodSimulationResults(posts, simulationResults)

  ctx.json({
    simulation: {
      prompt_id: prompt.id,
      time_window_hours: timeWindowHours,
      sample_count: posts.length,
      would_flag_count: results.filter(result => result.flagged).length,
      // What a real flag does in this community; a dry run never acts.
      automod_action: prompt.automod_action,
      false_positive_estimate: falsePositiveEstimate,
    },
    results,
  })
})
