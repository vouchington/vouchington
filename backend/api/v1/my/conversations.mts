import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import {
  toConversationTranscript,
  toMessageTranscript,
} from '@services/conversations-messages/transcript'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import {
  getConversationById,
  getConversationsByCreatedById,
  updateConversationTitle,
  softDeleteConversation,
  currentUserCanViewConversation,
  currentUserCanUpdateConversation,
  currentUserCanDeleteConversation,
} from '@services/conversations-messages'
import { getConversationMessagesByConversationId } from '@services/conversations-messages/messages'
import {
  parseJsonBody,
  requireAuth,
  validateRequestContract,
  validateUUIDParam,
} from '../../response-helpers.mts'
import { apiQuery } from '../../api-query-contract.mts'
import { prepareQueryForValidation } from '@modules/pagination/prepare-query'
import { assertNotSuspended } from '@services/users'
import {
  buildPageInfo,
  decodeUuidCursor,
  encodeCursor,
  isSimpleCursor,
  simplePaginationParser,
} from '@modules/pagination'

type UpdateConversationTitleRequest = { title: string }

// GET /api/v1/my/conversations
app.route('/api/v1/my/conversations').get(async (ctx: Context) => {
  apiQuery('GET:/api/v1/my/conversations', simplePaginationParser)
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/conversations')

  const { after: encodedAfter, limit } = parseRuntimePagination(simplePaginationParser, ctx.query)
  const after = encodedAfter
    ? decodeUuidCursor(encodedAfter, isSimpleCursor, 'Invalid conversation cursor')
    : undefined
  const query = prepareQueryForValidation(ctx.query, simplePaginationParser.queryContract)
  if (ctx.query.limit !== undefined) query.limit = limit
  validateRequestContract(ctx, 'GET:/api/v1/my/conversations', { query })

  const conversations = await getConversationsByCreatedById(currentUser.id, {
    after,
    limit,
  })

  const hasMore = conversations.length > limit
  const results = conversations.slice(0, limit)

  ctx.json({
    results: results.map(toConversationTranscript),
    page_info: buildPageInfo(results, {
      hasNextPage: hasMore,
      getCursor: conversation => ({ id: conversation.id }),
    }),
  })
})

// GET /api/v1/my/conversations/:conversationId/messages
app.route('/api/v1/my/conversations/:conversationId/messages').get(async (ctx: Context) => {
  const conversationId = validateUUIDParam(ctx, 'conversationId')
  const currentUser = await requireAuth(
    ctx,
    'GET:/api/v1/my/conversations/:conversationId/messages',
  )

  const conversation = await getConversationById(conversationId)

  if (!conversation) ctx.throw(404, 'Conversation not found')
  if (!(await currentUserCanViewConversation(currentUser, conversation)))
    ctx.throw(403, 'Access denied')
  validateRequestContract(ctx, 'GET:/api/v1/my/conversations/:conversationId/messages', {
    path: ctx.params,
  })

  const { after: encodedAfter, limit } = parseRuntimePagination(simplePaginationParser, ctx.query)
  const after = encodedAfter
    ? decodeUuidCursor(encodedAfter, isSimpleCursor, 'Invalid message cursor')
    : undefined
  const messages = await getConversationMessagesByConversationId(conversationId, {
    after,
    limit,
    probeForNextPage: true,
  })
  const hasMore = messages.length > limit
  const results = hasMore ? messages.slice(1) : messages
  ctx.json({
    results: results.map(toMessageTranscript),
    page_info: {
      has_next_page: hasMore,
      start_cursor: results.at(-1) ? encodeCursor({ id: results.at(-1)!.id }) : null,
      end_cursor: hasMore && results[0] ? encodeCursor({ id: results[0].id }) : null,
    },
  })
})

// PATCH /api/v1/my/conversations/:conversationId
app.route('/api/v1/my/conversations/:conversationId').patch(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/my/conversations/:conversationId')

  const conversationId = ctx.params.conversationId!
  const conversation = await getConversationById(conversationId)

  if (!conversation) ctx.throw(404, 'Conversation not found')
  if (!(await currentUserCanUpdateConversation(currentUser, conversation)))
    ctx.throw(403, 'Access denied')

  const body = (await parseJsonBody(ctx, '10kb')) as UpdateConversationTitleRequest
  validateRequestContract(ctx, 'PATCH:/api/v1/my/conversations/:conversationId', {
    path: ctx.params,
    body,
  })

  const updated = await updateConversationTitle(conversationId, body.title, currentUser.id)
  ctx.json({ conversation: updated ? toConversationTranscript(updated) : null })
})

// DELETE /api/v1/my/conversations/:conversationId
app.route('/api/v1/my/conversations/:conversationId').delete(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'DELETE:/api/v1/my/conversations/:conversationId')

  const conversationId = ctx.params.conversationId!
  const conversation = await getConversationById(conversationId)

  if (!conversation) ctx.throw(404, 'Conversation not found')
  if (!(await currentUserCanDeleteConversation(currentUser, conversation)))
    ctx.throw(403, 'Access denied')
  validateRequestContract(ctx, 'DELETE:/api/v1/my/conversations/:conversationId', {
    path: ctx.params,
  })

  await softDeleteConversation(conversationId, currentUser.id)

  ctx.setStatus(204)
})
