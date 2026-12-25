import type { TransactionQuery } from '@data-stores/psql'
import { replaceReviewExperienceLinks } from '../review-experience-links.mts'
import { persistExperience } from '@services/experiences/persist'
import sql from 'sql-template-strings'
import { createPostModerationContent, createPostTextEmbeddingContent } from '../content.mts'
import type { Post, UpdatePostChanges } from '../types.mts'
import type { PrivateUser } from '@services/users/types'
import { normalizeContentLanguageTag } from '@ts-shared/languages/content-languages'
import {
  experienceProofFactsChanged,
  invalidatePostProofVerification,
} from '../invalidate-proof-verification.mts'
import assert from 'http-assert'

export async function writePostUpdates(params: {
  changed: boolean
  contentChanged: boolean
  moderatedContentChanged: boolean
  hasAiSummaryUpdate: boolean
  creator: PrivateUser
  changes: UpdatePostChanges
  query: TransactionQuery
  post: Post
}) {
  const { changed, changes, contentChanged, creator, query, post } = params
  const hasStructuredDataUpdates = changes.structured_data !== undefined
  if (changes.review_experience_ids !== undefined) {
    assert(creator.id === post.created_by_id, 403, 'Only the author can change linked experiences')
    await replaceReviewExperienceLinks(
      creator,
      post.id,
      changes.is_anonymous ?? post.is_anonymous,
      changes.review_experience_ids,
      { query },
    )
  }
  if (!contentChanged && !hasStructuredDataUpdates && !changed) return

  const updateQuery = sql`/* updatePost */ UPDATE posts SET updated_by_id = ${creator.id}`
  appendFieldUpdates(updateQuery, post, changes)
  if (params.moderatedContentChanged) appendContentHashes(updateQuery, post, changes)
  updateQuery.append(sql` WHERE id = ${post.id}`)
  if (changes.is_anonymous !== undefined) {
    updateQuery.append(
      sql` AND (experience_series_id IS NULL OR is_anonymous = ${changes.is_anonymous})`,
    )
  }
  const { rowCount } = await query(updateQuery)
  if (changes.is_anonymous !== undefined) {
    assert(rowCount, 422, 'Experiences in a series must keep the same anonymity')
  }
  if (params.hasAiSummaryUpdate && post.post_type === 'story') {
    // Only the current summary loses attribution. The original call stays in the usage ledger.
    await query(sql`/* clearEditedStorySummaryGeneration */
      UPDATE story_posts SET prompt_version_id = NULL, resolved_model = NULL
      WHERE post_id = ${post.id}
    `)
  }
  if (hasStructuredDataUpdates && post.post_type === 'experience') {
    await persistExperience(
      post.id,
      changes.experience_template_key,
      changes.structured_data,
      null,
      { query },
    )
    if (experienceProofFactsChanged(post, changes)) {
      await invalidatePostProofVerification(post.id, { query })
    }
  }
}

function appendFieldUpdates(
  updateQuery: ReturnType<typeof sql>,
  post: Post,
  changes: UpdatePostChanges,
) {
  if (changes.url_id !== undefined) updateQuery.append(sql`, url_id = ${changes.url_id}`)
  if (changes.markdown !== undefined) updateQuery.append(sql`, markdown = ${changes.markdown}`)
  if (changes.title !== undefined) updateQuery.append(sql`, title = ${changes.title}`)
  if (post.post_type !== 'comment' && changes.broadcast) {
    updateQuery.append(sql`, broadcast = ${changes.broadcast}`)
  }
  if (post.post_type !== 'comment' && changes.privacy) {
    updateQuery.append(sql`, privacy = ${changes.privacy}`)
  }
  if (changes.is_anonymous !== undefined) {
    updateQuery.append(sql`, is_anonymous = ${changes.is_anonymous}`)
  }
  if (changes.ai_summary_markdown !== undefined) {
    updateQuery.append(sql`, ai_summary_markdown = ${changes.ai_summary_markdown}`)
  }
  if (changes.declared_language !== undefined) {
    updateQuery.append(
      sql`, declared_language = ${normalizeContentLanguageTag(changes.declared_language ?? null)}`,
    )
  }
}

function appendContentHashes(
  updateQuery: ReturnType<typeof sql>,
  post: Post,
  changes: UpdatePostChanges,
) {
  const newTitle = changes.title ?? post.title
  const newMarkdown = changes.markdown ?? post.markdown
  const newStructuredData = changes.structured_data ?? post.structured_data
  const newAiSummaryMarkdown = changes.ai_summary_markdown ?? post.ai_summary_markdown ?? ''
  const embeddingContentSha = createPostTextEmbeddingContent({
    title: newTitle,
    markdown: newMarkdown,
    structured_data: newStructuredData,
    ai_summary_markdown: newAiSummaryMarkdown,
  }).content_sha256
  const moderationContentSha = createPostModerationContent({
    title: newTitle,
    markdown: newMarkdown,
    ai_summary_markdown: newAiSummaryMarkdown,
    images: post.images ?? [],
    structured_data: newStructuredData,
  }).content_sha256
  updateQuery.append(sql`, gemini_embedding_2_content_sha256 = ${embeddingContentSha}`)
  updateQuery.append(sql`, llm_moderation_content_sha256 = ${moderationContentSha}`)
}
