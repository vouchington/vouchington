import type { TransactionQuery } from '@data-stores/psql'
import { resetPostClearance } from '@services/post-clearance'
import assert from 'http-assert'
import sql from 'sql-template-strings'

export type PostImagePublicationState = {
  title: string
  markdown: string
  bonus_requirements: string | null
  outcome_text: string | null
  ai_summary_markdown: string | null
  llm_moderation_content_sha256: Buffer
  clearance_version: string
  approved_at: Date | null
  rejected_at: Date | null
  in_review_at: Date | null
  clearance_changed_by_id: string | null
  clearance_public_reason_code: string | null
  clearance_private_note: string | null
  clearance_platform_override: boolean
}

export async function getLockedPostImagePublicationState(
  query: TransactionQuery,
  postId: string,
): Promise<PostImagePublicationState> {
  const { rows } = await query<PostImagePublicationState>(sql`/* setPostImages:publicationState */
    SELECT post.title,
      post.markdown,
      bank_experience.bonus_requirements,
      experience.outcome_text,
      post.ai_summary_markdown,
      post.llm_moderation_content_sha256,
      post.clearance_version,
      post.approved_at,
      post.rejected_at,
      post.in_review_at,
      post.clearance_changed_by_id,
      post.clearance_public_reason_code,
      (
        -- cross-partition: the current override note remains in its retained monthly child
        SELECT change.private_note FROM post_clearance_changes change
        WHERE change.post_id = post.id
          AND change.id >= fn_min_uuidv7(post.clearance_changed_at)
          AND change.id < fn_min_uuidv7(post.clearance_changed_at + interval '1 millisecond')
          AND change.platform_override_clearance_version = post.clearance_version
          AND post.clearance_is_platform_override
        LIMIT 1
      ) AS clearance_private_note,
      post.clearance_is_platform_override AS clearance_platform_override
    FROM posts post
    LEFT JOIN experiences experience ON experience.post_id = post.id
    LEFT JOIN bank_account_experiences bank_experience ON bank_experience.post_id = experience.post_id
    WHERE post.id = ${postId}
    -- lock-reason: prevents: publishing images using clearance or owner state that changed during the write; writer: post image updates and moderation clearance.
    FOR NO KEY UPDATE OF post
  `)
  assert(rows.length > 0, 404, 'Post not found')
  return rows[0]
}

export async function resetPostImageClearance(
  query: TransactionQuery,
  postId: string,
  changedById: string,
): Promise<string | null> {
  await resetPostClearance(postId, changedById, { query })
  const { rows } = await query<{ clearance_version: string }>(sql`
    /* setPostImages:currentClearance */
    SELECT clearance_version
    FROM posts
    WHERE id = ${postId}
  `)
  return rows[0]?.clearance_version ?? null
}
