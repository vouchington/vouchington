import { userTag } from '@ts-shared/cache/cache-tags'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  getPrivateUserByIdOrSlug,
  isAdminUser,
  updateUser,
  deleteOwnAccount,
  deleteUserAsStaff,
  assertNotSuspended,
  isUserSearchIndexable,
  type UpdateUserOptions,
} from '@services/users'
import {
  getUserPublicByAnyCached,
  getUserPublicByIdOrSlugCached,
  getOwnerProfileMetricsCached,
  getUserMetricsByAnyCached,
} from '@services/entity-fetch'
import { getPublicBlueskyAccount } from '@services/bluesky-accounts'
import { getProfileLinksCached } from '@services/my/profile-links'
import { createVoteClearHandler, createVoteHandler } from '../../election-vote-handler.mts'
import { getUserVouchElectionById } from '@services/elections-votes/user-vouch'
import { userVouchVoteOptions } from '@services/elections-votes/user-vouch/vote-handler-options'
import { getUserVouchContextResponse } from './get-user-vouch-context-response.mts'
import renderMarkdown from '@services/markdown'
import {
  apiNoRequestBody,
  apiOpenApiNoContent,
  apiRequestContract,
  apiResponse,
} from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import type { ElectionVoteRequest } from '@voucha/types/entities/election'
import { userProfileQueryContract } from './user-profile-query-helpers.mts'
import {
  parseJsonBody,
  getOptionalAuthAndRateLimit,
  requireAuth,
  requireAuthForSuspendedException,
  setAnonymousPublicCacheHeaders,
  validateRequestContract,
} from '../../response-helpers.mts'

type DeleteUserBody = { re_auth_token?: string }

app
  .route('/api/v1/users/:idOrSlug')
  .get(async (ctx: Context) => {
    const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/users/:idOrSlug')
    const includeBio = ctx.query.include_bio === '1'
    const recognizedIncludeBio = ctx.query.include_bio === '1' || ctx.query.include_bio === '0'
    apiQuery('GET:/api/v1/users/:idOrSlug', userProfileQueryContract)
    validateRequestContract(ctx, 'GET:/api/v1/users/:idOrSlug', {
      path: ctx.params,
      query: recognizedIncludeBio ? { include_bio: ctx.query.include_bio } : {},
    })
    const idOrSlug = ctx.params.idOrSlug!

    setAnonymousPublicCacheHeaders(ctx, currentUser)
    // Check if user is requesting their own profile (by ID or username)
    const isSelf =
      currentUser?.id.toLowerCase() === idOrSlug.toLowerCase() ||
      (currentUser?.username && idOrSlug.toLowerCase() === currentUser.username.toLowerCase())

    const selfUser = isSelf ? currentUser : null
    let resolvedUser
    if (isSelf) {
      ctx.assert(selfUser, 404, 'User not found')
      resolvedUser = selfUser
    } else if (isAdminUser(currentUser ?? null)) {
      resolvedUser = await getPrivateUserByIdOrSlug(idOrSlug)
      ctx.assert(resolvedUser, 404, 'User not found')
    } else {
      const publicUser = await getUserPublicByIdOrSlugCached(idOrSlug)
      resolvedUser = publicUser && currentUser?.id === publicUser.id ? currentUser : publicUser
      ctx.assert(resolvedUser, 404, 'User not found')
    }

    const isAdminViewer = isAdminUser(currentUser ?? null)
    const [
      user_metrics,
      profile_links,
      bluesky_account,
      user_bio_html,
      user_vouch_election,
      is_search_indexable,
    ] = await Promise.all([
      currentUser?.id === resolvedUser.id && !isAdminViewer
        ? getOwnerProfileMetricsCached(currentUser)
        : getUserMetricsByAnyCached(resolvedUser.id, currentUser ?? undefined),
      getProfileLinksCached(resolvedUser.id),
      getPublicBlueskyAccount(resolvedUser.id),
      includeBio && resolvedUser.markdown ? renderMarkdown(resolvedUser.markdown) : null,
      isAdminViewer ? getUserVouchElectionById(resolvedUser.id) : Promise.resolve(null),
      isUserSearchIndexable(resolvedUser.id),
    ])

    ctx.set('Cache-Tag', userTag(resolvedUser.id))

    const response = {
      user: resolvedUser,
      user_metrics,
      profile_links,
      bluesky_account,
      user_bio_html,
      is_search_indexable,
      ...(isAdminViewer ? { user_vouch_election } : {}),
    }
    if (selfUser) {
      ctx.json(
        apiResponse('GET:/api/v1/users/:idOrSlug#self', {
          ...response,
          user: selfUser,
        }),
      )
      return
    }
    ctx.json(response)
  })
  .patch(async (ctx: Context) => {
    const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/users/:idOrSlug')
    assertNotSuspended(currentUser)
    const body = (await parseJsonBody(ctx, '1mb')) as UpdateUserOptions
    validateRequestContract(ctx, 'PATCH:/api/v1/users/:idOrSlug', { path: ctx.params, body })
    const updated = await updateUser(currentUser, ctx.params.idOrSlug!, body)
    ctx.json({ user: updated })
  })
  .delete(async (ctx: Context) => {
    const currentUser = await requireAuthForSuspendedException(
      ctx,
      'DELETE:/api/v1/users/:idOrSlug',
    )
    const body = ctx.request.is('json')
      ? ((await parseJsonBody(ctx, '10kb')) as DeleteUserBody)
      : {}
    validateRequestContract(ctx, 'DELETE:/api/v1/users/:idOrSlug', { path: ctx.params, body })
    const idOrSlug = ctx.params.idOrSlug!
    const isSelf =
      currentUser.id.toLowerCase() === idOrSlug.toLowerCase() ||
      currentUser.username?.toLowerCase() === idOrSlug.toLowerCase()
    const user = isSelf ? currentUser : await getPrivateUserByIdOrSlug(idOrSlug)
    ctx.assert(user, 404, 'User not found')
    if (currentUser.id === user.id) {
      await deleteOwnAccount({
        userId: currentUser.id,
        session: await ctx.getSessionTokenData(),
        reAuthToken: body.re_auth_token,
      })
    } else {
      assertNotSuspended(currentUser)
      await deleteUserAsStaff(currentUser, user)
    }
    ctx.setStatus(202)
    ctx.json(apiResponse('DELETE:/api/v1/users/:idOrSlug', { logout: currentUser.id === user.id }))
  })

const userVouchVoteHandler = createVoteHandler(userVouchVoteOptions)

const clearUserVouchVoteHandler = createVoteClearHandler({
  ...userVouchVoteOptions,
  routeKey: 'DELETE:/api/v1/users/:id/vouch-vote',
  requestContractOperation: 'DELETE:/api/v1/users/:id/vouch-vote',
})

app.route('/api/v1/users/:id/vouch-vote').put(async ctx => {
  apiRequestContract<'PUT:/api/v1/users/:id/vouch-vote', ElectionVoteRequest<'sentiment'>>(
    'PUT:/api/v1/users/:id/vouch-vote',
  )
  apiOpenApiNoContent('PUT:/api/v1/users/:id/vouch-vote', 204)
  await userVouchVoteHandler(ctx)
})

app.route('/api/v1/users/:id/vouch-vote').delete(async ctx => {
  apiNoRequestBody('DELETE:/api/v1/users/:id/vouch-vote')
  apiOpenApiNoContent('DELETE:/api/v1/users/:id/vouch-vote', 204)
  await clearUserVouchVoteHandler(ctx)
})

app.route('/api/v1/users/:id/vouch-context').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/users/:id/vouch-context')
  validateRequestContract(ctx, 'GET:/api/v1/users/:id/vouch-context', { path: ctx.params })
  const target = await getUserPublicByAnyCached(ctx.params.id!)
  ctx.assert(target, 404, 'User not found')
  const response: Awaited<ReturnType<typeof getUserVouchContextResponse>> =
    target.id === currentUser.id
      ? {
          positive_by_following: { total: 0, users: [] },
          negative_by_following: { total: 0, users: [] },
          election_vote: null,
        }
      : await getUserVouchContextResponse(currentUser, target.id)
  ctx.json(apiResponse('GET:/api/v1/users/:id/vouch-context', response))
})
