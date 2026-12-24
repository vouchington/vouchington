import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import app from '../../app.mts'
import { apiQuery } from '../../api-query-contract.mts'
import type { Context } from '@jongleberry/api-server'
import { requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { currentUserCanModerateCommunity, loadCommunityWithViewer } from '@services/communities'
import { loadModlogContext } from '@services/moderation-training'
import {
  searchModeratorActions,
  currentUserCanViewCommunityModlog,
  MODERATOR_ACTION_TYPES,
} from '@services/moderator-actions'
import { getUserPublicByAnyCachedBatch } from '@services/entity-fetch'
import { isModerationStaff } from '@services/users'
import { canViewPostsBatch } from '@services/posts'
import { MODERATION_SYSTEM_USERNAME } from '@services/users/constants'
import { maskModlogAdminOnlyTarget } from '@services/moderation-reports/target-author'
import { defineQueryContract, queryEnum } from '@vouchington/pagination'
import { createPaginationParser } from '@modules/pagination'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'

const parser = createPaginationParser({
  cursor: { type: 'simple' },
  limit: { default: 25, max: 100 },
})
const modlogFilters = defineQueryContract({ action_type: queryEnum(MODERATOR_ACTION_TYPES) })

// GET /api/v1/communities/:idOrSlug/modlog
app.route('/api/v1/communities/:idOrSlug/modlog').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/communities/:idOrSlug/modlog', parser, modlogFilters)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/communities/:idOrSlug/modlog')
  const { idOrSlug } = ctx.params as { idOrSlug: string }

  const { community, membership } = await loadCommunityWithViewer(idOrSlug, currentUser.id)

  const canViewModlog = currentUserCanViewCommunityModlog(currentUser, community, membership)
  if (!canViewModlog) {
    // Return 404 for private communities to non-staff/non-members (information hiding).
    // A non-member should not be able to distinguish a valid private community from a missing one.
    const isPrivate = community.visibility !== 'public'
    ctx.assert(
      false,
      isPrivate && !isModerationStaff(currentUser) && !membership ? 404 : 403,
      'Forbidden',
    )
  }

  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/modlog', {
    path: ctx.params,
  })

  const { limit, after } = parseRuntimePagination(parser, ctx.query)
  const rawActionType = ctx.query.action_type as string | undefined
  const actionType = MODERATOR_ACTION_TYPES.includes(rawActionType as never)
    ? (rawActionType as (typeof MODERATOR_ACTION_TYPES)[number])
    : undefined
  const query = prepareQueryForValidation(ctx.query, {
    ...parser.queryContract,
    ...modlogFilters.queryContract,
  })
  if (ctx.query.limit !== undefined) query.limit = limit
  const normalizedQuery = Object.fromEntries(
    Object.entries(query).filter(([key]) => key !== 'action_type' || actionType !== undefined),
  )
  validateRequestContract(ctx, 'GET:/api/v1/communities/:idOrSlug/modlog', {
    query: normalizedQuery,
  })

  const result = await searchModeratorActions({
    communityId: community.id,
    limit,
    after,
    actionType,
  })

  const actorIds: string[] = []
  for (const r of result.results) {
    if (r.actor_user_id !== null) actorIds.push(r.actor_user_id)
  }
  const [users, context] = await Promise.all([
    getUserPublicByAnyCachedBatch(actorIds),
    loadModlogContext({
      communityId: community.id,
      actions: result.results,
      canViewPosts: posts =>
        canViewPostsBatch(currentUser, posts, { includeModeratedRemovedPost: true }),
      moderationSystemUsername: MODERATION_SYSTEM_USERNAME,
      viewerCanReinstate:
        !community.archived_at &&
        currentUserCanModerateCommunity(currentUser, community, membership),
    }),
  ])
  const actors = users.reduce<Record<string, unknown>>((acc, u) => {
    if (u) acc[u.id] = u
    return acc
  }, {})

  ctx.json({
    results: result.results.map(r => ({
      __entity_type: 'moderator_action' as const,
      id: r.id,
    })),
    page_info: result.page_info,
    moderator_actions: result.results.reduce<Record<string, unknown>>((acc, r) => {
      acc[r.id] = maskModlogAdminOnlyTarget(r, currentUser)
      return acc
    }, {}),
    users: actors,
    ...context,
  })
})
