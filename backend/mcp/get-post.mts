import type { MergedToolSource } from './create-merged-tool.mts'
import { postReferenceSchema } from './entity-reference-schema.mts'
import type { BasicUser } from '@services/users/types'
import { resolveReadableThread } from './mcp-post-access.mts'
import { mcpPostSchema, toMcpPosts, type McpPost } from './mcp-post-output.mts'
import type { Post } from '@services/posts/types'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { pickProperties } from './read-tool-output-schema.mts'

type ToolArgs = {
  post_id: string
}

type DetailedPost = McpPost & Pick<Post, 'experience_template_key' | 'structured_data'>

const postSchema = mcpPostSchema(true)
const experienceFields = ['experience_template_key', 'structured_data'] as const
const detailsSchema = {
  ...postSchema,
  properties: {
    ...(postSchema['properties'] as Record<string, Record<string, unknown>>),
    ...pickProperties('Post', experienceFields),
  },
  required: [...(postSchema['required'] as string[]), ...experienceFields],
}

type ToolResult = { success: true; post: DetailedPost } | { success: false; error: string }

const tool: MergedToolSource<ToolArgs, ToolResult> = {
  schema: {
    description:
      'Details: experience_template_key, structured_data. REST id/slug access. Hidden/missing/deleted: Post not found. Unreadable deleted/unmoderated comments with replies: placeholders. Threads: ancestors/descendants.',
    parameters: {
      type: 'object',
      properties: {
        post_id: postReferenceSchema,
      },
      required: ['post_id'],
    },
  },
  meta: {
    audience: 'user',
    title: 'Get Post',
    requiredScopes: ['posts:read'],
    annotations: { readOnlyHint: true },
    api: [{ method: 'GET', path: '/api/v1/posts/:idOrSlug' }],
    outputSchema: outcomeSchema('success', { post: detailsSchema }),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const thread = await resolveReadableThread(currentUser, args.post_id)
      if (!thread) return { success: false, error: 'Post not found' }
      const post = (await toMcpPosts([thread.post], { details: true, viewer: thread.viewer }))[0]!
      return {
        success: true,
        post: {
          ...post,
          experience_template_key: post.placeholder_state
            ? null
            : (thread.post.experience_template_key ?? null),
          structured_data: post.placeholder_state ? null : (thread.post.structured_data ?? null),
        },
      }
    },
}

export default tool
