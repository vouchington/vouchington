import { beginTransaction } from '@data-stores/psql'
import { runSequentially } from '@modules/utils/run-sequentially'
import { invalidate } from '@services/entity-cache/invalidate'
import { enqueueCreatePostEmbedding } from '@queues/gemini-embeddings/enqueues'
import {
  admitAutomatedPostModeration,
  projectPostClearance,
  resetPostClearance,
} from '@services/post-clearance'
import sql from 'sql-template-strings'
import { createPostTextEmbeddingContent, createPostModerationContent } from './content.mts'
import { recordPostPublicationChange } from '@services/post-publication'

export async function updateStoryPostAgentResult(
  postId: string,
  _postTitle: string,
  aiSummaryMarkdown: string,
  generation?: { promptVersionId: string; resolvedModel: string } | 'recover',
): Promise<void> {
  await using query = await beginTransaction()
  const contentSha256 = await updatePostInTransaction()
  await query.commit()
  if (!contentSha256) return

  // Re-enqueue downstream workers so they pick up the new ai_summary_markdown content.
  await Promise.all([enqueueCreatePostEmbedding(postId), admitAutomatedPostModeration(postId)])
  // Text that was already checked has no job left to run, so its stored results decide here.
  await projectPostClearance(postId, contentSha256)

  await invalidate.posts(postId)

  async function updatePostInTransaction(): Promise<Buffer | null> {
    const { rowCount } = await query(sql`/* updateStoryPostAgentResult:writeSummary */
      UPDATE posts SET ai_summary_markdown = ${aiSummaryMarkdown}
      WHERE id = ${postId} AND post_type = 'story'
        AND (${generation !== 'recover'} OR ai_summary_markdown = ${aiSummaryMarkdown})
    `)
    if (rowCount === 0) return null

    // A spend-free recovery reuses the saved summary and its original provenance.
    if (generation && generation !== 'recover') {
      await query(sql`/* updateStoryPostAgentResult:recordGeneration */
        UPDATE story_posts
        SET prompt_version_id = ${generation.promptVersionId}, resolved_model = ${generation.resolvedModel}
        WHERE post_id = ${postId}
      `)
    }

    // Read hash inputs after the summary write settles concurrent edits on this post.
    const { rows: postRows } = await query<{
      title: string | null
      markdown: string | null
      structured_data: unknown
      images: Array<{ image_id: string; order_index: number; caption?: string }> | null
    }>(sql`/* updateStoryPostAgentResult:readHashInputs */
      SELECT
        title,
        markdown,
        NULL::jsonb AS structured_data,
        COALESCE((
          SELECT JSON_AGG(
            jsonb_build_object(
              'image_id', post_images.image_id,
              'order_index', post_images.order_index,
              'caption', post_images.caption
            )
            ORDER BY post_images.order_index
          )
          FROM post_images
          JOIN images ON images.id = post_images.image_id
            AND images.deleted_at IS NULL
            AND images.upload_completed_at IS NOT NULL
            AND images.quarantine_pending_at IS NULL
          WHERE post_images.post_id = posts.id
        ), '[]'::json) AS images
      FROM posts
      WHERE id = ${postId}
    `)
    const post = postRows[0]!
    const currentTitle = post.title ?? ''
    const currentMarkdown = post.markdown ?? ''
    const embeddingContentSha = createPostTextEmbeddingContent({
      title: currentTitle,
      markdown: currentMarkdown,
      structured_data: post.structured_data,
      ai_summary_markdown: aiSummaryMarkdown,
    }).content_sha256
    const moderationContentSha = createPostModerationContent({
      title: currentTitle,
      markdown: currentMarkdown,
      structured_data: post.structured_data,
      ai_summary_markdown: aiSummaryMarkdown,
      images: post.images ?? [],
    }).content_sha256
    const { rows: hashRows } = await query<{
      prior_sha256: Buffer | null
    }>(sql`/* updateStoryPostAgentResult:writeHashes */
      UPDATE posts
      SET gemini_embedding_2_content_sha256 = ${embeddingContentSha},
          llm_moderation_content_sha256 = ${moderationContentSha}
      WHERE id = ${postId}
      RETURNING old.llm_moderation_content_sha256 AS prior_sha256
    `)
    const contentChanged = !hashRows[0]!.prior_sha256?.equals(moderationContentSha)
    await runSequentially([
      // Unchanged moderated text keeps its decision, as an unchanged post edit does.
      async () => contentChanged && (await resetPostClearance(postId, null, { query })),
      () =>
        recordPostPublicationChange(query, {
          scope: { type: 'post', postId },
          reason: 'post_content_reset',
        }),
    ])
    return moderationContentSha
  }
}
