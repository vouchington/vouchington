import type { MergedToolSource } from './create-merged-tool.mts'
import { postReferenceSchema } from './entity-reference-schema.mts'
import type { BasicUser } from '@services/users/types'
import { resolveReadableThread } from './mcp-post-access.mts'
import {
  COMMUNITY_REVIEW_STATES,
  getAuthorCommunityReviewState,
  type CommunityReviewState,
} from '@services/communities/publications/author-review-state'
import { mcpPostSchema, toMcpPosts, type McpPost } from './mcp-post-output.mts'
import type { Post } from '@services/posts/types'
import { outcomeSchema } from '@vouchington/mcp-server/schema'
import { pickProperties } from './read-tool-output-schema.mts'
import { componentSchema } from './route-response-schema.mts'
import { getReviewLinkedExperiences } from '@services/posts/review-experience-link-reads'
import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import { sanitizePromptInjection, wrapExternalContent } from '@jongleberry/vurst-prompt'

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

type ToolResult =
  | {
      success: true
      post: DetailedPost
      review_linked_experiences?: ReviewLinkedExperience[]
      community_review_state?: CommunityReviewState
    }
  | { success: false; error: string }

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
    outputSchema: outcomeSchema(
      'success',
      {
        post: detailsSchema,
        review_linked_experiences: componentSchema('ReviewLinkedExperiences'),
        community_review_state: { type: 'string', enum: [...COMMUNITY_REVIEW_STATES] },
      },
      ['review_linked_experiences', 'community_review_state'],
    ),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const thread = await resolveReadableThread(currentUser, args.post_id, {
        includeOwnUnapprovedCommunityPost: true,
      })
      if (!thread) return { success: false, error: 'Post not found' }
      const [posts, linkedExperiences, communityReviewState] = await Promise.all([
        toMcpPosts([thread.post], { details: true, viewer: thread.viewer }),
        getReviewLinkedExperiences(thread.viewer ?? null, thread.post).then(
          experiences => experiences && Promise.all(experiences.map(sanitizeLinkedExperience)),
        ),
        getAuthorCommunityReviewState(thread.viewer, thread.post),
      ])
      const post = posts[0]!
      return {
        success: true,
        post: {
          ...post,
          experience_template_key: post.placeholder_state
            ? null
            : (thread.post.experience_template_key ?? null),
          structured_data: post.placeholder_state ? null : (thread.post.structured_data ?? null),
        },
        ...(linkedExperiences && { review_linked_experiences: linkedExperiences }),
        ...(communityReviewState && { community_review_state: communityReviewState }),
      }
    },
}

async function sanitizeLinkedExperience(
  experience: ReviewLinkedExperience,
): Promise<ReviewLinkedExperience> {
  const [title, seriesPreview] = await Promise.all([
    sanitizeExperienceTitle(experience.title),
    experience.series_preview &&
      Promise.all(
        experience.series_preview.map(async member => ({
          ...member,
          title: await sanitizeExperienceTitle(member.title),
        })),
      ),
  ])
  return { ...experience, title, ...(seriesPreview && { series_preview: seriesPreview }) }
}

async function sanitizeExperienceTitle(title: string): Promise<string> {
  return wrapExternalContent(await sanitizePromptInjection(title, { isTitle: true }), {
    source: 'post',
    contentType: 'title',
  })
}

export default tool
