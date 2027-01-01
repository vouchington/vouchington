import { apiHeaders, type ApiArrayContract } from '@vouchington/utils/api-response-contract'
import { parseIdempotencyKeyHeader } from '@services/contribution-gating/admit-route-contribution'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import {
  listMyMessageConversations,
  createMyMessageConversation,
} from '@services/messaging/my-message-commands'
import { apiQuery } from '../../api-query-contract.mts'
import { preciseTimestampPaginationParser } from '@modules/pagination'
import type { ApiUuidContract } from '../../request-contract-types.mts'
import type { MESSAGE_RECIPIENTS_MAX } from '@services/user-product-limits'
type CreateConversationRequest =
  | { user_id: ApiUuidContract }
  | { user_ids: ApiArrayContract<ApiUuidContract, 1, typeof MESSAGE_RECIPIENTS_MAX, false> }

app.route('/api/v1/my/messages').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/messages', preciseTimestampPaginationParser)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/messages')
  const result = await listMyMessageConversations(currentUser, ctx.query, input =>
    validateRequestContract(ctx, 'GET:/api/v1/my/messages', input),
  )
  ctx.json(result)
})

app.route('/api/v1/my/messages').post(async (ctx: Context) => {
  apiHeaders('POST:/api/v1/my/messages', {
    request: { 'Idempotency-Key': { type: 'string', format: 'uuid' } },
    responses: {
      409: {
        errors: [
          {
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'This Idempotency-Key was already used for a different request.',
          },
        ],
      },
    },
  })
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/messages')
  const result = await createMyMessageConversation(
    currentUser,
    async () => (await parseJsonBody(ctx, '10kb')) as CreateConversationRequest,
    input =>
      validateRequestContract(ctx, 'POST:/api/v1/my/messages', {
        ...input,
        header: ctx.req.headers,
      }),
    parseIdempotencyKeyHeader(ctx.req.headers['idempotency-key']),
  )
  ctx.setStatus(201)
  ctx.json(result)
})
