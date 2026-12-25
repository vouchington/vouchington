import { persistExperience } from '@services/experiences/persist'
import { resolveExperienceSubject } from '@services/experiences/subjects'
import type { TransactionQuery } from '@data-stores/psql/types'
import type { ContentProvenance } from '@voucha/types/entities/content-provenance'
import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput } from '../types.mts'
import type { InsertProjection, PostsTableRow } from '../posts-table-row.mts'
import type { CreatePostDefaults } from './validation.mts'
import type { PostScope } from './community-scope-types.mts'
import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import createHttpError from 'http-errors'
import { createPostTextEmbeddingContent, createPostModerationContent } from '../content.mts'
import { setPostClearanceStatus } from '@services/post-clearance'
import { normalizeContentLanguageTag } from '@ts-shared/languages/content-languages'
import { resolveExperienceSeries } from '../experience-series-write.mts'
import { replaceReviewExperienceLinks } from '../review-experience-links.mts'
import { reviewVersionSql } from '@services/communities/publications/get'

export async function insertPost({
  creator,
  defaults,
  isAdminCreator,
  options,
  provenance,
  scope,
  sourceUrlId,
  updates,
}: {
  creator: PrivateUser
  defaults: CreatePostDefaults
  isAdminCreator: boolean
  options: { query: TransactionQuery }
  provenance: ContentProvenance
  scope: PostScope
  sourceUrlId?: string
  updates: CreatePostInput
}) {
  const subject =
    defaults.postType === 'experience'
      ? await resolveExperienceSubject(
          creator,
          updates.subject_individual_id?.toLowerCase(),
          options.query,
        )
      : null
  const experienceSeriesId = updates.follow_up_to_post_id
    ? await resolveExperienceSeries(
        creator.id,
        updates.follow_up_to_post_id,
        subject?.individualId ?? null,
        defaults.isAnonymous,
        options,
      )
    : null
  const embeddingContentSha = createPostTextEmbeddingContent(updates).content_sha256
  const moderationContentSha = createPostModerationContent({
    title: updates.title ?? '',
    markdown: updates.markdown ?? '',
    images: updates.images ?? [],
    structured_data: updates.structured_data,
  }).content_sha256
  const statement = sql`/* createPost */
      INSERT INTO posts (
        post_type, title, markdown, created_by_id, parent_post_id, root_post_id, community_id,
        broadcast, privacy, is_anonymous, gemini_embedding_2_content_sha256,
        llm_moderation_content_sha256,
        declared_language, url_id, creation_source_url_id,
        created_via, created_via_oauth_client_id, experience_series_id
      )
      VALUES (
        ${defaults.postType}, ${updates.title || ''}, ${updates.markdown || ''}, ${creator.id},
        ${scope.parentId}, ${scope.rootId}, ${scope.communityId}, ${defaults.broadcast},
        ${defaults.privacy}, ${defaults.isAnonymous}, ${embeddingContentSha},
        ${moderationContentSha},
        ${normalizeContentLanguageTag(updates.declared_language ?? null)},
        ${defaults.postType === 'link' ? (updates.url_id ?? null) : null}, ${sourceUrlId ?? null},
        ${provenance.createdVia}, ${provenance.oauthClientId}, ${experienceSeriesId}
      )
      RETURNING id, title, markdown, ai_summary_markdown, broadcast, privacy, is_anonymous,
        declared_language, deleted_at, archived_at, community_id, root_post_id,
        `
    .append(reviewVersionSql('posts'))
    .append(' AS review_version')
  const { rows } = await write<
    Pick<
      PostsTableRow,
      | 'id'
      | 'title'
      | 'markdown'
      | 'ai_summary_markdown'
      | 'broadcast'
      | 'privacy'
      | 'is_anonymous'
      | 'declared_language'
      | 'deleted_at'
      | 'archived_at'
      | 'community_id'
      | 'root_post_id'
    > & { review_version: string }
  >(statement, options)
  const { review_version: reviewVersion, ...insertedRow } = rows[0]!
  // What `readCommunityModerationInput` answers for this post, without reading it back. Its text
  // and review rules need no check here: `posts_check` requires a title, markdown or AI summary,
  // this insert sets no AI summary, and a new review is undecided.
  const moderationInput = scope.communityId
    ? { inputSha256: moderationContentSha, communityId: scope.communityId, reviewVersion }
    : null
  const post = {
    ...(insertedRow satisfies InsertProjection<typeof insertedRow, 'post'>),
    structured_data: updates.structured_data ?? null,
    experience_template_key: updates.experience_template_key ?? null,
  }
  if (updates.review_experience_ids?.length) {
    await replaceReviewExperienceLinks(
      creator,
      post.id,
      defaults.isAnonymous,
      updates.review_experience_ids,
      options,
    )
  }
  if (subject) {
    try {
      await persistExperience(
        post.id,
        updates.experience_template_key,
        updates.structured_data,
        subject,
        options,
      )
    } catch (err) {
      if (
        err instanceof Error &&
        'constraint' in err &&
        err.constraint === 'fk_experiences__subject_household_member_id'
      ) {
        throw createHttpError(409, 'Experience subject is no longer in your household', {
          cause: err,
        })
      }
      throw err
    }
  }
  if (isAdminCreator) {
    await setPostClearanceStatus(
      post.id,
      'approved',
      creator.id,
      options,
      {},
      {
        isCreationModerationBypass: isAdminCreator,
      },
    )
  }
  return { post, moderationInput }
}
