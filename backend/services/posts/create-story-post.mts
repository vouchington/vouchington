import { write } from '@data-stores/psql'
import type { QueryOptions } from '@data-stores/psql/types'
import { SYSTEM_PROVENANCE } from '@voucha/types/entities/content-provenance'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { createPostSlug } from './slugs.mts'
import { getPostByAny } from './get.mts'
import type { Post } from './types.mts'
import type { InsertProjection, PostsTableRow } from './posts-table-row.mts'
import { createPostRevision, computePostChanges } from '@services/post-revisions'
import { setPostClearanceStatus } from '@services/post-clearance'

// The platform authors story posts, whichever request or job asked for the story.
export async function insertStoryPostRecord(
  input: {
    title: string
    aiSummaryMarkdown: string
    createdById: string
    embeddingContentSha: Buffer
    moderationContentSha: Buffer
  },
  options: QueryOptions,
): Promise<Post> {
  const { rows: postRows } = await write<
    Pick<
      PostsTableRow,
      | 'id'
      | 'title'
      | 'markdown'
      | 'ai_summary_markdown'
      | 'broadcast'
      | 'privacy'
      | 'is_anonymous'
      | 'structured_data'
      | 'experience_template_key'
      | 'declared_language'
      | 'deleted_at'
      | 'archived_at'
    >
  >(
    sql`/* insertStoryPostRecord */
    INSERT INTO posts (
      post_type,
      title,
      markdown,
      ai_summary_markdown,
      created_by_id,
      broadcast,
      privacy,
      is_anonymous,
      gemini_embedding_2_content_sha256,
      llm_moderation_content_sha256,
      created_via,
      created_via_oauth_client_id
    )
    SELECT
      'story',
      ${input.title},
      '',
      ${input.aiSummaryMarkdown},
      ${input.createdById},
      'everyone',
      'public',
      false,
      ${input.embeddingContentSha},
      ${input.moderationContentSha},
      ${SYSTEM_PROVENANCE.createdVia},
      ${SYSTEM_PROVENANCE.oauthClientId}
    FROM users author
    WHERE author.id = ${input.createdById} AND author.deleted_at IS NULL
      AND author.platform_account_kind = 'system'
    RETURNING id, title, markdown, ai_summary_markdown, broadcast, privacy, is_anonymous, NULL::jsonb AS structured_data,
      NULL::text AS experience_template_key, declared_language, deleted_at, archived_at
  `,
    options,
  )
  const rawPost = postRows[0] satisfies InsertProjection<(typeof postRows)[number], 'story'>
  assert(rawPost, 409, 'System user @story-teller is not active')

  await setPostClearanceStatus(rawPost.id as string, 'approved', input.createdById, options)

  await createPostSlug(rawPost, undefined, options)

  const changes = computePostChanges(null, rawPost)
  await createPostRevision(rawPost.id as string, 'create', changes, input.createdById, options)

  const fullPost = await getPostByAny(rawPost.id as string, options)
  assert(fullPost, 500, 'Failed to retrieve created story post')

  return fullPost
}
