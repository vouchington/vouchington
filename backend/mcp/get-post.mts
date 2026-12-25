import type { MergedToolSource } from './create-merged-tool.mts'
import { postReferenceSchema } from './entity-reference-schema.mts'
import type { BasicUser, PrivateUser } from '@services/users/types'
import { canViewPost } from '@services/posts/check-privacy-access'
import { resolveReadableThread } from './mcp-post-access.mts'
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

/**
 * The thread has already admitted the post. A community review the direct rule would refuse was
 * admitted as its author's own or as a removal its moderator may read, so is not checked again.
 */
async function getAdmittedReviewLinkedExperiences(viewer: PrivateUser | null, post: Post) {
  const isBeyondDirectRead =
    post.post_type === 'review' && post.community_id != null && !(await canViewPost(viewer, post))
  return getReviewLinkedExperiences(viewer, post, { isBeyondDirectRead })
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
  | { success: true; post: DetailedPost; review_linked_experiences?: ReviewLinkedExperience[] }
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
      },
      ['review_linked_experiences'],
    ),
  },
  function:
    (currentUser: BasicUser) =>
    async (args: ToolArgs): Promise<ToolResult> => {
      const thread = await resolveReadableThread(currentUser, args.post_id, {
        includeOwnUnapprovedCommunityPost: true,
        includeModeratedRemovedPost: true,
      })
      if (!thread) return { success: false, error: 'Post not found' }
      const [posts, linkedExperiences] = await Promise.all([
        toMcpPosts([thread.post], { details: true, viewer: thread.viewer }),
        getAdmittedReviewLinkedExperiences(thread.viewer ?? null, thread.post).then(
          experiences => experiences && Promise.all(experiences.map(sanitizeLinkedExperience)),
        ),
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
