import { toConversationTranscript } from '@services/conversations-messages/transcript'
import type { Context } from '@jongleberry/api-server'
import { createConversation } from '@services/conversations-messages/create'
import { assertNotSuspended } from '@services/users'
import app from '../../../app.mts'
import { parseJsonBody, requireAuth, validateRequestContract } from '../../../response-helpers.mts'

app.route('/api/v1/conversations').post(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'POST:/api/v1/conversations')
  assertNotSuspended(currentUser)

  const body = (await parseJsonBody(ctx, '1mb')) as Record<string, unknown>
  validateRequestContract(ctx, 'POST:/api/v1/conversations', { body })
  // Native clients can omit the title at creation and save it later with PATCH.
  const title = typeof body.title === 'string' ? body.title : ''

  const conversation = await createConversation(currentUser.id, title)

  ctx.json({ conversation: toConversationTranscript(conversation) })
})
