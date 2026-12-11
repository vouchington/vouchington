import {
  experienceCommunityRequest,
  experienceCommunityWire,
} from '../../native-experience-response.mts'
import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { clampAnonLimit } from '@services/pagination'
import { validateTopicSearchTerms, resolveCommunityHashtagQuery } from '@services/search-params'
import { getRequestContentProvenance } from '@modules/request-client-info/content-provenance'
import app from '../../app.mts'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  requireAuth,
  validateRequestContract,
} from '../../response-helpers.mts'
import {
  searchCommunities,
  createCommunity,
  validateCreateCommunityInput,
  getPendingApplicationCommunityIds,
  getCommunityMemberBatch,
  type CreateCommunityInput,
} from '@services/communities'
import { assertCanCreateCommunity } from '@services/communities/authorization'
import { verifyCaptchaOrAttestation } from '@services/captcha'
import { assertNotSuspended, type PrivateUser } from '@services/users'
import {
  attachCommunityProvenance,
  attachWrittenCommunityProvenance,
} from '@services/content-provenance'
import { assertWithinContributionActionLimit } from '@services/contribution-gating/limits'
import { getBookmarksForEntities } from '@services/bookmarks/get'
import { searchCommunitiesCached } from '@services/entity-fetch/search-caches'
import { indexById } from '@modules/utils'

import {
  parseCommunitiesListQuery,
  parseEligiblePostType,
  communitiesQuery,
} from './list-query.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { parseStringArray } from '@ts-shared/utils/query'

app
  .route('/api/v1/communities')
  .get(async (ctx: Context) => {
    apiQuery('GET:/api/v1/communities', communitiesQuery)
    const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/communities')

    const rawQ = ctx.query.q as string | undefined
    let limit = ctx.query.limit ? Number(ctx.query.limit) : undefined
    const after = ctx.query.after as string | undefined
    const memberIdParam = ctx.query.member_id as string | undefined
    if (memberIdParam !== undefined && memberIdParam !== 'me')
      ctx.throw(400, 'Invalid member_id value')
    if (memberIdParam === 'me') ctx.assert(currentUser, 401, 'Unauthorized')
    const memberUserId = memberIdParam === 'me' ? currentUser?.id : undefined
    const eligiblePostType = parseEligiblePostType(ctx, currentUser)
    const { sort, listType, listScopeParam, feedCategory } = parseCommunitiesListQuery(
      ctx,
      currentUser,
    )

    const hasListType = ctx.query.has_list_type === 'true'
    const hasListItems = ctx.query.has_list_items === 'true'

    if (!currentUser && limit !== undefined) {
      limit = clampAnonLimit(limit)
    }

    validateTopicSearchTerms(ctx.query, ['topic'], true)
    const topicParam = ctx.query.topic
    const topicParams = parseStringArray(topicParam)
    if (
      typeof topicParam === 'string' &&
      topicParam.split(',').some(topicId => topicId.trim() === '')
    ) {
      ctx.throw(400, 'Invalid topic UUID format')
    }
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    for (const id of topicParams) {
      if (!uuidRegex.test(id)) {
        ctx.throw(400, 'Invalid topic UUID format')
      }
    }
    const query = prepareQueryForValidation(ctx.query, communitiesQuery.queryContract)
    if (eligiblePostType !== undefined) query.eligible_post_type = eligiblePostType
    if (limit !== undefined) query.limit = limit
    if (ctx.query.has_list_type !== undefined) query.has_list_type = hasListType
    if (ctx.query.has_list_items !== undefined) query.has_list_items = hasListItems
    const validationQuery = Object.fromEntries(
      Object.entries(query).filter(([, value]) => value !== ''),
    )
    validateRequestContract(ctx, 'GET:/api/v1/communities', { query: validationQuery })

    const hashtagQuery = await resolveCommunityHashtagQuery(rawQ)
    const topicIds = [...new Set([...hashtagQuery.topicIds, ...topicParams])]

    const communitySearch = {
      search: hashtagQuery.search,
      limit,
      after,
      memberUserId,
      sort,
      listType,
      listScope: listScopeParam as 'mine' | undefined,
      feedCategory,
      hasListType: hasListType || undefined,
      hasListItems: hasListItems || undefined,
      topicIds: topicIds.length > 0 ? topicIds : undefined,
      hashtagHasNoMatches: hashtagQuery.hashtagHasNoMatches,
      eligiblePostType,
    }
    const result = currentUser
      ? await searchCommunities({ ...communitySearch, currentUser })
      : await searchCommunitiesCached(communitySearch)

    const communities = result.results

    setAnonymousPublicCacheHeaders(ctx, currentUser)

    const communityIds = communities.map(c => c.id)

    const [labelledCommunities, [communityMemberships, pendingApplicationCommunityIds]] =
      await Promise.all([
        attachCommunityProvenance(communities, currentUser),
        currentUser
          ? Promise.all([
              getCommunityMemberBatch(currentUser.id, communityIds),
              getPendingApplicationCommunityIds(currentUser.id, communityIds),
            ])
          : [null, null],
      ])

    const searchResults = communities.map(c => ({ __entity_type: 'community' as const, id: c.id }))

    const output: Record<string, unknown> = {
      results: searchResults,
      page_info: result.page_info,
      communities: indexById(
        labelledCommunities.map(community => experienceCommunityWire(ctx, community)),
      ),
      users: result.users,
      community_metrics: result.community_metrics,
    }

    if (currentUser) {
      output.community_memberships = communityMemberships
      output.pending_application_community_ids = [...(pendingApplicationCommunityIds ?? new Set())]
      output.bookmarks = getBookmarksForEntities(currentUser, 'community', communityIds)
    }

    ctx.setType('json')
    await ctx.pipeline(streamJsonObject(output))
  })
  .post(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'POST:/api/v1/communities')
    const provenance = getRequestContentProvenance()
    assertNotSuspended(currentUser)
    assertCanCreateCommunity(currentUser)

    // Finish request validation and admission checks before creating community rows.
    const body = await prepareCommunityCreateInput(ctx, currentUser)

    const community = await createCommunity(currentUser.id, provenance, body)
    const { owner: _owner, ...communityData } = community

    ctx.setStatus(201)
    ctx.json({
      community: experienceCommunityWire(
        ctx,
        await attachWrittenCommunityProvenance(communityData, currentUser),
      ),
    })
  })

async function prepareCommunityCreateInput(
  ctx: Context,
  currentUser: PrivateUser,
): Promise<CreateCommunityInput> {
  const raw = experienceCommunityRequest(ctx, await parseJsonBody(ctx, '1mb')) as Record<
    string,
    unknown
  >
  validateRequestContract(ctx, 'POST:/api/v1/communities', { body: raw })
  const body = raw as CreateCommunityInput
  body.member_invites_allowed_at = raw.member_invites_allowed_at ? new Date() : null
  body.post_approval_required_at = raw.post_approval_required_at ? new Date() : null
  validateCreateCommunityInput(body)
  const membershipPlan = currentUser.membership_plan ?? null
  await verifyCaptchaOrAttestation(ctx, raw, { actionTag: 'communities.create' })
  await assertWithinContributionActionLimit(currentUser, membershipPlan, 'community')
  return body
}
