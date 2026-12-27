import { loadModmailReplyAccess, replyToModmailThread } from '@services/modmail/member-actions'
import { parseRuntimePagination } from '@voucha/api/runtime-pagination'
import { apiHeaders } from '@vouchington/utils/api-response-contract'
import { parseIdempotencyKeyHeader } from '@services/contribution-gating/admit-route-contribution'
import app from '../../app.mts'
import type { Context } from '@jongleberry/api-server'
import { isUUID } from '@modules/utils'
import { getRequestContentProvenance } from '@modules/request-client-info/content-provenance'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../response-helpers.mts'
import { assertNotSuspended } from '@services/users'
import { loadCommunityWithViewer } from '@services/communities'
import { getModmailThread, currentUserCanViewModmailThread } from '@services/modmail'
import { getConversationMessages } from '@services/messaging'
import {
  decodeUuidCursor,
  encodeCursor,
  isSimpleCursor,
  simplePaginationParser,
} from '@modules/pagination'

// GET /api/v1/communities/:idOrSlug/modmail/:conversationId/messages
app
  .route('/api/v1/communities/:idOrSlug/modmail/:conversationId/messages')
  .get(async (ctx: Context) => {
    const currentUser = await requireAuth(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/modmail/:conversationId/messages',
    )

    const { idOrSlug, conversationId } = ctx.params as {
      idOrSlug: string
      conversationId: string
    }
    ctx.assert(isUUID(conversationId), 422, 'Invalid conversation ID')
    const [{ community, membership }, thread] = await Promise.all([
      loadCommunityWithViewer(idOrSlug, currentUser.id),
      getModmailThread(conversationId),
    ])

    ctx.assert(thread, 404, 'Modmail thread not found')
    ctx.assert(thread.community_id === community.id, 404, 'Modmail thread not found')

    const isMod = currentUserCanViewModmailThread(currentUser, community, membership)
    const isSubject = thread.subject_user_id === currentUser.id
    ctx.assert(isMod || isSubject, 403, 'Access denied')
    validateRequestContract(
      ctx,
      'GET:/api/v1/communities/:idOrSlug/modmail/:conversationId/messages',
      { path: ctx.params },
    )

    const { after: encodedAfter, limit } = parseRuntimePagination(simplePaginationParser, ctx.query)
    const after = encodedAfter
      ? decodeUuidCursor(encodedAfter, isSimpleCursor, 'Invalid message cursor')
      : undefined
    const messages = await getConversationMessages(conversationId, {
      after,
      limit,
    })
    const hasMore = messages.length > limit
    const results = hasMore ? messages.slice(1) : messages
    ctx.json({
      results,
      page_info: {
        has_next_page: hasMore,
        start_cursor: results.at(-1) ? encodeCursor({ id: results.at(-1)!.id }) : null,
        end_cursor: hasMore && results[0] ? encodeCursor({ id: results[0].id }) : null,
      },
    })
  })

// POST /api/v1/communities/:idOrSlug/modmail/:conversationId/messages
app
  .route('/api/v1/communities/:idOrSlug/modmail/:conversationId/messages')
  .post(async (ctx: Context) => {
    apiHeaders('POST:/api/v1/communities/:idOrSlug/modmail/:conversationId/messages', {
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
    const currentUser = await requireAuth(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/modmail/:conversationId/messages',
    )
    const provenance = getRequestContentProvenance()
    assertNotSuspended(currentUser)

    const { idOrSlug, conversationId } = ctx.params as {
      idOrSlug: string
      conversationId: string
    }
    ctx.assert(isUUID(conversationId), 422, 'Invalid conversation ID')
    const access = await loadModmailReplyAccess(currentUser, idOrSlug, conversationId)

    const body = (await parseJsonBody(ctx, '10kb')) as Record<string, unknown>
    validateRequestContract(
      ctx,
      'POST:/api/v1/communities/:idOrSlug/modmail/:conversationId/messages',
      { path: ctx.params, header: ctx.req.headers, body },
    )
    const message = await replyToModmailThread(
      currentUser,
      access,
      provenance,
      body.text as string,
      { idempotencyKey: parseIdempotencyKeyHeader(ctx.req.headers['idempotency-key']) },
    )

    ctx.setStatus(201)
    ctx.json({ message: { ...message, sender_username: currentUser.username } })
  })
