import app from '../../app.mts'
import { deleteShare } from '@services/follower-distributions/delete'
import { readOptionalJsonBody } from '../auth/optional-json-body.mts'
import type { Context } from '@jongleberry/api-server'
import {
  markFollowerDistributionFailed,
  parseShareNote,
  parseSendFollowersInput,
  sendPostToFollowers,
  sharePostWithFollowers,
} from '@services/follower-distributions'
import type { FOLLOWER_DISTRIBUTION_RECIPIENTS_MAX } from '@services/user-product-limits'
import { assertNotSuspended } from '@services/users'
import { enqueueProcessFollowerDistribution } from '@queues/follower-distributions/enqueues'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import {
  apiRequestContract,
  apiResponse,
  type ApiArrayContract,
} from '@vouchington/utils/api-response-contract'
import type { ApiUuidContract } from '../../request-contract-types.mts'

type SendFollowersRequestContract =
  | { audience: 'all_followers'; note?: string }
  | {
      audience: 'selected_followers'
      note?: string
      recipient_user_ids: ApiArrayContract<
        ApiUuidContract,
        1,
        typeof FOLLOWER_DISTRIBUTION_RECIPIENTS_MAX,
        true
      >
    }

app.route('/api/v1/shares/:distributionId').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/shares/:distributionId')
  assertNotSuspended(currentUser)
  validateRequestContract(ctx, 'DELETE:/api/v1/shares/:distributionId', { path: ctx.params })
  await deleteShare(currentUser.id, validateUUIDParam(ctx, 'distributionId'))
  ctx.setStatus(204)
})

app.route('/api/v1/posts/:idOrSlug/shares').post(async (ctx: Context) => {
  apiRequestContract<'POST:/api/v1/posts/:idOrSlug/shares', { note?: string }>(
    'POST:/api/v1/posts/:idOrSlug/shares',
  )

  const currentUser = await requireAuth(ctx, 'POST:/api/v1/posts/:idOrSlug/shares')
  assertNotSuspended(currentUser)
  validateRequestContract(ctx, 'POST:/api/v1/posts/:idOrSlug/shares', { path: ctx.params })

  const body = await readOptionalJsonBody(ctx, '8kb')
  if (body !== undefined) {
    ctx.assert(
      ctx.req.headers['content-type']?.split(';')[0]?.trim() === 'application/json',
      415,
      'Expected JSON',
    )
    validateRequestContract(ctx, 'POST:/api/v1/posts/:idOrSlug/shares', { body })
  }
  const result = await sharePostWithFollowers(
    currentUser,
    ctx.params.idOrSlug!,
    body === undefined ? undefined : parseShareNote(body).note,
  )
  await enqueueDistributionOrMarkFailed(result.distribution_id)
  ctx.setStatus(202)
  ctx.json(apiResponse('POST:/api/v1/posts/:idOrSlug/shares', result))
})

app.route('/api/v1/posts/:idOrSlug/sends').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/posts/:idOrSlug/sends')
  assertNotSuspended(currentUser)

  apiRequestContract<'POST:/api/v1/posts/:idOrSlug/sends', SendFollowersRequestContract>(
    'POST:/api/v1/posts/:idOrSlug/sends',
  )
  validateRequestContract(ctx, 'POST:/api/v1/posts/:idOrSlug/sends', { path: ctx.params })
  // A post that cannot be sent answers before a bad body does, so a body error is held until the
  // service has read the post in its own transaction. The body is read here, before that
  // transaction opens, so a slow client never holds a database connection.
  // ast-grep-ignore: no-three-sequential-awaits -- each step consumes the previous result: the parsed body feeds the send, whose distribution id feeds the enqueue
  const input = await readSendFollowersInput(ctx)
  const result = await sendPostToFollowers(currentUser, ctx.params.idOrSlug!, () => {
    if (input instanceof Error) throw input
    return input
  })

  await enqueueDistributionOrMarkFailed(result.distribution_id)
  ctx.setStatus(202)
  ctx.json(apiResponse('POST:/api/v1/posts/:idOrSlug/sends', result))
})

async function readSendFollowersInput(
  ctx: Context,
): Promise<ReturnType<typeof parseSendFollowersInput> | Error> {
  try {
    const body = await parseJsonBody(ctx, '128kb')
    validateRequestContract(ctx, 'POST:/api/v1/posts/:idOrSlug/sends', { body })
    return parseSendFollowersInput(body)
  } catch (err) {
    return err instanceof Error ? err : new Error(String(err))
  }
}

async function enqueueDistributionOrMarkFailed(distributionId: string) {
  try {
    await enqueueProcessFollowerDistribution(distributionId)
  } catch (err) {
    await markFollowerDistributionFailed(distributionId, 'Failed to enqueue follower distribution')
    throw err
  }
}
