import { messageConsistency } from '@services/messaging/message-page'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import {
  listMyConversationMessages,
  sendMyConversationMessage,
  listMyConversationParticipants,
} from '@services/messaging/my-message-commands'
import { apiHeaders } from '@vouchington/utils/api-response-contract'
import { parseIdempotencyKeyHeader } from '@services/contribution-gating/admit-route-contribution'
import { apiQuery } from '../../api-query-contract.mts'
import { simplePaginationParser } from '@modules/pagination'
type SendMessageRequest = { text: string; expected_recipient_ids?: string[] }

app.route('/api/v1/my/messages/:conversationId/messages').get(async (ctx: Context) => {
  apiQuery(
    'GET:/api/v1/my/messages/:conversationId/messages',
    simplePaginationParser,
    messageConsistency,
  )
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/messages/:conversationId/messages')
  const result = await listMyConversationMessages(currentUser, ctx.params, ctx.query, input =>
    validateRequestContract(ctx, 'GET:/api/v1/my/messages/:conversationId/messages', input),
  )
  ctx.json(result)
})

app.route('/api/v1/my/messages/:conversationId/messages').post(async (ctx: Context) => {
  apiHeaders('POST:/api/v1/my/messages/:conversationId/messages', {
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
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/my/messages/:conversationId/messages')
  const result = await sendMyConversationMessage(
    currentUser,
    ctx.params,
    async () => (await parseJsonBody(ctx, '10kb')) as SendMessageRequest,
    input =>
      validateRequestContract(ctx, 'POST:/api/v1/my/messages/:conversationId/messages', {
        ...input,
        header: ctx.req.headers,
      }),
    parseIdempotencyKeyHeader(ctx.req.headers['idempotency-key']),
  )
  ctx.setStatus(201)
  ctx.json(result)
})

app.route('/api/v1/my/messages/:conversationId/participants').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/messages/:conversationId/participants', simplePaginationParser)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/messages/:conversationId/participants')
  const result = await listMyConversationParticipants(currentUser, ctx.params, ctx.query, input =>
    validateRequestContract(ctx, 'GET:/api/v1/my/messages/:conversationId/participants', input),
  )
  ctx.json(result)
})
