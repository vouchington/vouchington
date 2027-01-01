import { getUserShares } from '@services/follower-distributions/user-shares'
import { wrapExternalContent, sanitizePromptInjection } from '@jongleberry/vurst-prompt'
import { outcomeSchema, objectSchema } from '@vouchington/mcp-server/schema'
import type { MergedToolSource } from './create-merged-tool.mts'
import { userReferenceSchema } from './entity-reference-schema.mts'
import { pageInputProperties, pageProperties } from './mcp-read-output.mts'
import { componentSchema } from './route-response-schema.mts'

type Input = { user_id: string; limit?: number; after?: string }
type Result = Awaited<ReturnType<typeof getUserShares>> & { success: true }

const shareFields = {
  id: { type: 'string' },
  shared_at: { type: 'string' },
  note: { type: ['string', 'null'] },
}

const tool: MergedToolSource<Input, Result> = {
  schema: {
    description:
      'Read visible shares and notes, newest first. Only your own shares include unavailable items without source details. Private sends are excluded. Even on short or empty pages, continue with page_info.end_cursor while page_info.has_next_page is true.',
    parameters: {
      type: 'object',
      properties: {
        user_id: userReferenceSchema,
        ...pageInputProperties('Shares', { min: 1, max: 100, default: 25 }),
      },
      required: ['user_id'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Read user shares',
    requiredScopes: ['users:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/users/:idOrSlug/shares' }],
    outputSchema: outcomeSchema('success', {
      shares_visibility: componentSchema('UserPrivacyAudience'),
      ...pageProperties({
        oneOf: [
          objectSchema({
            ...shareFields,
            entity_id: { type: 'string' },
            entity_type: { enum: ['post', 'rss_feed_item'] },
            title: { type: 'string' },
            path: { type: 'string' },
          }),
          objectSchema({ ...shareFields, unavailable: { const: true } }),
        ],
      }),
    }),
  },
  function:
    currentUser =>
    async ({ user_id, limit, after }) => {
      const page = await getUserShares(currentUser, user_id, { limit, after })
      const results = await Promise.all(
        page.results.map(async row => {
          const note = row.note
            ? wrapExternalContent(await sanitizePromptInjection(row.note), {
                source: 'user',
                contentType: 'note',
              })
            : null
          if ('unavailable' in row) return { ...row, note }
          return {
            ...row,
            note,
            title: wrapExternalContent(
              await sanitizePromptInjection(row.title, { isTitle: true }),
              {
                source: row.entity_type,
                contentType: 'title',
              },
            ),
          }
        }),
      )
      return { success: true, ...page, results }
    },
}
export default tool
