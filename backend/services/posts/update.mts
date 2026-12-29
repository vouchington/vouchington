import {
  assessPostLinkEdit,
  persistPostLinkEdit,
  assertCommunityLinkEditAllowed,
} from './update/link-url.mts'
import { recomputePostHackerNewsFlag } from './hacker-news-flags.mts'
import type { PrivateUser } from '@services/users/types'
import type { Post, UpdatePostChanges } from './types.mts'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { beginTransaction } from '@data-stores/psql'
import { createPostSlug } from './slugs.mts'
import { getPostByAny } from './get.mts'
import { getPostModerationInput } from './moderation-input.mts'
import createHttpError from 'http-errors'
import { archivePost, unarchivePost } from './archive.mts'
import { resetPostClearance } from '@services/post-clearance'
import { assertValidPostCategoryUpdate, assertValidPostUpdate } from './update/validation.mts'
import { assertValidAudienceUpdate } from './update/audience.mts'
import { writePostUpdates } from './update/post-update-query.mts'
import { createUpdatePostRevision } from './update/revisions.mts'
import { syncPostExperienceTopicsInTransaction } from './update/experience-relations.mts'
import { normalizeContentLanguageTag } from '@ts-shared/languages/content-languages'
import sql from 'sql-template-strings'
import { finalizePostUpdateAndDeliver } from './update/post-commit-delivery.mts'
import { lockPostUpdateMutationScopes } from './category-user-locks.mts'
import {
  castSynchronizedPostCategoryVotes,
  synchronizePostCategoriesInTransaction,
} from './update/category-synchronization.mts'
import {
  loadPostUpdateTopics,
  recordPostUpdatePublicationChanges,
} from './update/publication-change.mts'
import {
  prepareLockedHashtagIntentChanges,
  type PostHashtagIntent,
} from './update/hashtag-intent.mts'
import { loadWritablePost } from './authorization.mts'
import { mapPostUpdateError } from './update/post-update-error.mts'
import { hasModeratedContentChange } from './update/moderated-content-change.mts'
import { assertPostingCooldown } from './create/posting-cooldown.mts'
import { postEditCooldownApplies } from './create/posting-cooldown-topics.mts'

export const updatePost = async (
  creator: PrivateUser,
  post: Post,
  requestedChanges: UpdatePostChanges,
  membershipPlan: ContributionLimitMembershipPlan = null,
  hashtagIntent?: PostHashtagIntent,
  delegated = false,
) => {
  await assertValidPostUpdate(creator, post, requestedChanges, membershipPlan, !!hashtagIntent)
  const assessment = await assessPostLinkEdit(post, requestedChanges)
  const checkCooldown = postEditCooldownApplies(post, requestedChanges, hashtagIntent)
  async function updatePostInTransaction() {
    let normalizedChanges = assessment.changes
    let changed = false
    let contentChanged = false
    let moderatedContentChanged = false
    let shouldEnqueuePostUpdated = false
    let previousPost = post
    let changes = normalizedChanges
    await using query = await beginTransaction({ serializable: checkCooldown })
    async function updatePostRows() {
      if (assessment.urls) {
        normalizedChanges = await persistPostLinkEdit(
          query,
          creator.id,
          assessment.changes,
          assessment.urls,
        )
        changes = normalizedChanges
      }
      const activeCategoryOwnerId = await lockPostUpdateMutationScopes(
        query,
        post.id,
        creator.id,
        normalizedChanges,
        hashtagIntent,
        delegated,
      )
      const options = { query }
      if (!delegated)
        // lock-reason: prevents: deriving categories or revisions from a post concurrently being edited; writer: normal post edits and hashtag mutations.
        await query(
          sql`/* updatePost.lock */ SELECT id FROM posts WHERE id = ${post.id} FOR NO KEY UPDATE`,
        )
      const currentPost = await getPostModerationInput(post.id, options)
      if (!currentPost) throw createHttpError(404, 'Post not found')
      if (delegated) await loadWritablePost(creator, post.id, 'edit', options, currentPost)
      if (hashtagIntent)
        changes = await prepareLockedHashtagIntentChanges(
          creator,
          currentPost,
          normalizedChanges,
          hashtagIntent,
          options,
        )
      const syncHashtagCategories = [changes.title, changes.markdown, changes.categories].some(
        value => value !== undefined,
      )
      await assertValidPostCategoryUpdate(creator, currentPost, changes, membershipPlan, options)
      previousPost = currentPost
      const [previousTopicIds, editCooldown] = await loadPostUpdateTopics(
        query,
        currentPost,
        syncHashtagCategories || changes.structured_data !== undefined,
        checkCooldown,
      )
      const hasContentUpdates =
        changes.markdown !== undefined ||
        changes.title !== undefined ||
        changes.structured_data !== undefined ||
        (changes.url_id !== undefined && changes.url_id !== currentPost.url_id)
      const hasAiSummaryUpdate =
        changes.ai_summary_markdown !== undefined &&
        changes.ai_summary_markdown !== currentPost.ai_summary_markdown
      moderatedContentChanged = hasModeratedContentChange(currentPost, changes)
      await assertCommunityLinkEditAllowed(creator, currentPost, changes, options)
      if (changes.slug) {
        await createPostSlug(currentPost, changes.slug, options)
        changed = true
      }
      if (await assertValidAudienceUpdate(currentPost, changes, options)) changed = true
      if (changes.is_anonymous !== undefined && changes.is_anonymous !== currentPost.is_anonymous)
        changed = true
      if (
        changes.declared_language !== undefined &&
        normalizeContentLanguageTag(changes.declared_language ?? null) !==
          currentPost.declared_language
      )
        changed = true
      contentChanged = hasContentUpdates || hasAiSummaryUpdate
      shouldEnqueuePostUpdated = changed || contentChanged || changes.categories !== undefined
      await writePostUpdates({
        changed,
        changes,
        contentChanged,
        moderatedContentChanged,
        hasAiSummaryUpdate,
        creator,
        query,
        post: currentPost,
      })
      if (changes.archive === true) {
        if (!currentPost.archived_at) shouldEnqueuePostUpdated = true
        await archivePost(currentPost.id, creator.id, { ...options, capturePublication: false })
      } else if (changes.archive === false) {
        if (currentPost.archived_at) shouldEnqueuePostUpdated = true
        await unarchivePost(currentPost.id, { ...options, capturePublication: false })
      }

      await Promise.all([
        createUpdatePostRevision(currentPost, changes, creator.id, options),
        syncPostExperienceTopicsInTransaction(currentPost, changes, options),
      ])
      await synchronizePostCategoriesInTransaction({
        changes,
        creator,
        post: currentPost,
        queryOptions: options,
        syncHashtagCategories,
      })
      if (editCooldown) await assertPostingCooldown(creator, membershipPlan, editCooldown)
      await castSynchronizedPostCategoryVotes({
        changes,
        creator,
        ownerId: activeCategoryOwnerId,
        post: currentPost,
        query,
        syncHashtagCategories,
      })

      if (moderatedContentChanged) {
        await resetPostClearance(post.id, creator.id, options)
      }
      await recordPostUpdatePublicationChanges(query, {
        changed,
        changes,
        contentChanged,
        post: currentPost,
        previousTopicIds,
        syncHashtagCategories,
      })

      if (changes.url_id !== undefined) await recomputePostHackerNewsFlag(post.id, options)
      return getPostByAny(post.id, options)
    }
    const result = await updatePostRows()
    await query.commit()
    return { changes, contentChanged, previousPost, shouldEnqueuePostUpdated, updatedPost: result! }
  }
  const updated = await updatePostInTransaction().catch(mapPostUpdateError)
  return finalizePostUpdateAndDeliver(updated)
}
