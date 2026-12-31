import app from '../../app.mts'
import { readOptionalJsonBody } from '../auth/optional-json-body.mts'
import type { Context } from '@jongleberry/api-server'
import {
  markFollowerDistributionFailed,
  parseShareNote,
  SHARE_NOTE_BODY_LIMIT,
  parseSendFollowersInput,
  sendRssFeedItemToFollowers,
  shareRssFeedItemWithFollowers,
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

app.route('/api/v1/rss-feed-items/:rssFeedItemId/shares').post(async (ctx: Context) => {
  apiRequestContract<'POST:/api/v1/rss-feed-items/:rssFeedItemId/shares', { note?: string }>(
    'POST:/api/v1/rss-feed-items/:rssFeedItemId/shares',
  )

  const currentUser = await requireAuth(ctx, 'POST:/api/v1/rss-feed-items/:rssFeedItemId/shares')
  assertNotSuspended(currentUser)
  validateRequestContract(ctx, 'POST:/api/v1/rss-feed-items/:rssFeedItemId/shares', {
    path: ctx.params,
  })
  const rssFeedItemId = validateUUIDParam(ctx, 'rssFeedItemId')

  const body = await readOptionalJsonBody(ctx, SHARE_NOTE_BODY_LIMIT)
  if (body !== undefined) {
    ctx.assert(
      ctx.req.headers['content-type']?.split(';')[0]?.trim() === 'application/json',
      415,
      'Expected JSON',
    )
    validateRequestContract(ctx, 'POST:/api/v1/rss-feed-items/:rssFeedItemId/shares', { body })
  }
  const result = await shareRssFeedItemWithFollowers(
    currentUser,
    rssFeedItemId,
    body === undefined ? undefined : parseShareNote(body).note,
  )
  await enqueueDistributionOrMarkFailed(result.distribution_id)
  ctx.setStatus(202)
  ctx.json(apiResponse('POST:/api/v1/rss-feed-items/:rssFeedItemId/shares', result))
})

app.route('/api/v1/rss-feed-items/:rssFeedItemId/sends').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/rss-feed-items/:rssFeedItemId/sends')
  assertNotSuspended(currentUser)

  apiRequestContract<
    'POST:/api/v1/rss-feed-items/:rssFeedItemId/sends',
    SendFollowersRequestContract
  >('POST:/api/v1/rss-feed-items/:rssFeedItemId/sends')
  validateRequestContract(ctx, 'POST:/api/v1/rss-feed-items/:rssFeedItemId/sends', {
    path: ctx.params,
  })
  const rssFeedItemId = validateUUIDParam(ctx, 'rssFeedItemId')
  // A missing item answers 404 before a bad body answers its error, so a body error is held until
  // the service has read the item in its own transaction. The body is read here, before that
  // transaction opens, so a slow client never holds a database connection.
  // ast-grep-ignore: no-three-sequential-awaits -- each step consumes the previous result: the parsed body feeds the send, whose distribution id feeds the enqueue
  const input = await readSendFollowersInput(ctx)
  const result = await sendRssFeedItemToFollowers(currentUser, rssFeedItemId, () => {
    if (input instanceof Error) throw input
    return input
  })

  await enqueueDistributionOrMarkFailed(result.distribution_id)
  ctx.setStatus(202)
  ctx.json(apiResponse('POST:/api/v1/rss-feed-items/:rssFeedItemId/sends', result))
})

async function readSendFollowersInput(
  ctx: Context,
): Promise<ReturnType<typeof parseSendFollowersInput> | Error> {
  try {
    const body = await parseJsonBody(ctx, '128kb')
    validateRequestContract(ctx, 'POST:/api/v1/rss-feed-items/:rssFeedItemId/sends', { body })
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
