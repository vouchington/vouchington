import { resolvePublicLocalizationBatch } from '@services/localization/resolve'
import { deletePostWrite } from '@services/post-writes'
import type { Tool } from '@services/openai-agents/tool-types'
import { requireActiveToolUser } from './private-user.mts'
import {
  loadWritablePost,
  postReferenceSchema,
  POST_WRITE_SCOPES,
} from './post-write-tool-support.mts'
import { successSchema } from '@vouchington/mcp-server/schema'
import type { PrivateUser } from '@services/users/types'

const tool: Tool<
  { id: string },
  { success: true; outcome: Awaited<ReturnType<typeof deletePostWrite>>; message: string }
> = {
  schema: {
    name: 'delete_post',
    type: 'function',
    description:
      'Delete a post or comment with website permissions. For another author’s published or Automod-held community post, an administrator first removes it from the community. The author can appeal. To delete it permanently, use Delete again on the website.',
    parameters: {
      type: 'object',
      properties: { id: postReferenceSchema },
      required: ['id'],
      additionalProperties: false,
    },
    strict: null,
  },
  meta: {
    audience: 'user',
    title: 'Delete Post',
    plan: 'plus',
    requiredScopes: POST_WRITE_SCOPES,
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    api: [{ method: 'DELETE', path: '/api/v1/posts/:idOrSlug' }],
    outputSchema: successSchema({
      outcome: { type: 'string', enum: ['deleted', 'removed_from_community'] },
      message: { type: 'string' },
    }),
  },
  function:
    currentUser =>
    async ({ id }) => {
      const user = await requireActiveToolUser(currentUser)
      const locale = user.ui_locale?.split('-')[0] ?? 'en'
      const { messages } = resolvePublicLocalizationBatch({
        consumer: 'web',
        locales: ['es', 'fr', 'pt'].includes(locale) ? [locale, 'en'] : ['en'],
        selectors: ['shared.postDeletion.*'],
      })
      const deleted = messages['shared.postDeletion.deleted']
      const removed = messages['shared.postDeletion.website']
      if (typeof deleted !== 'string' || typeof removed !== 'string')
        throw new Error('Missing post deletion messages')
      const outcome = await deleteAuthorizedPost(user, id)
      return { success: true, outcome, message: outcome === 'deleted' ? deleted : removed }
    },
}

async function deleteAuthorizedPost(user: PrivateUser, id: string) {
  const { post, communityMemberRole } = await loadWritablePost(user, id, 'delete')
  return deletePostWrite(user, post, { communityMemberRole, delegated: true })
}

export default tool
