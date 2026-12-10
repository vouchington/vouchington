import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import { currentUserCanUpdatePost, assertPostContentEditable } from '../authorization.mts'
import { assertValidReviewContent } from '../validate-review-content.mts'
import type { Post, UpdatePostChanges } from '../types.mts'
import { createCodedError } from '@vouchington/sentry'
import { OFFICIAL_ACCOUNT_TRUST_SIGNAL_FORBIDDEN } from '@modules/on-error/error-codes'
import { isPlatformAccount } from '@services/users'
import { assertManualCategoryInputLimit } from '@services/tag-limits'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { validatePostCategories } from '../create/validation.mts'
import { getPostHashtagKeys, getRetainedPostCategories } from '../hashtags.mts'
import { getPostCategoryStandingCount } from './category-standing.mts'
import { assertValidExperienceUpdate } from './experience-validation.mts'
import type { QueryOptions } from '@data-stores/psql/types'
import { assertReviewExperienceLinkInput } from '../review-experience-links.mts'

export async function assertValidPostUpdate(
  creator: PrivateUser,
  post: Post,
  changes: UpdatePostChanges,
  membershipPlan: ContributionLimitMembershipPlan = null,
  hashtagIntent = false,
  options: QueryOptions = {},
) {
  assertPostUpdatePreflight(creator, post, changes, hashtagIntent)
  if (
    post.post_type === 'review' &&
    changes.markdown !== undefined &&
    !creator.roles.includes('administrator')
  ) {
    assertValidReviewContent(changes.markdown)
  }
  assert(
    post.post_type !== 'topic_recommendation',
    422,
    'Use the dedicated recommendation workflow',
  )
  assert(
    changes.declared_language == null || typeof changes.declared_language === 'string',
    422,
    'declared_language must be a string or null',
  )
  if (changes.structured_data !== undefined || changes.experience_template_key !== undefined) {
    await assertValidExperienceUpdate(creator, membershipPlan, post, changes, options)
  }
}

export function assertPostUpdatePreflight(
  creator: PrivateUser,
  post: Post,
  changes: UpdatePostChanges,
  hashtagIntent = false,
): void {
  assert(currentUserCanUpdatePost(creator, post), 403, 'Forbidden')
  assertReviewExperienceLinkInput(post.post_type, changes.review_experience_ids)
  if (Array.isArray(changes.categories)) assertManualCategoryInputLimit(changes.categories.length)
  if (changes.ai_summary_markdown !== undefined) {
    assert(
      creator.roles.includes('administrator'),
      403,
      'Only administrators can update ai_summary_markdown',
    )
  }
  if (
    changes.title !== undefined ||
    changes.markdown !== undefined ||
    changes.structured_data !== undefined ||
    changes.review_experience_ids !== undefined ||
    changes.url !== undefined ||
    changes.url_id !== undefined ||
    changes.categories !== undefined ||
    hashtagIntent
  ) {
    if (
      isPlatformAccount(creator) &&
      (post.post_type === 'review' || post.post_type === 'experience')
    ) {
      throw createCodedError(
        403,
        'Official and automated accounts cannot edit community reviews or experiences.',
        OFFICIAL_ACCOUNT_TRUST_SIGNAL_FORBIDDEN,
      )
    }
    const contentEditNow = Date.now()
    assertPostContentEditable(creator, post, contentEditNow)
  }
}

export async function assertValidPostCategoryUpdate(
  creator: PrivateUser,
  post: Post,
  changes: UpdatePostChanges,
  membershipPlan: ContributionLimitMembershipPlan,
  options?: QueryOptions,
): Promise<void> {
  if (
    changes.categories !== undefined ||
    changes.title !== undefined ||
    changes.markdown !== undefined ||
    changes.structured_data !== undefined
  ) {
    const categories = changes.categories ?? (await getRetainedPostCategories(post.id, options))
    const finalHashtagKeys = new Set(
      getPostHashtagKeys({
        ...changes,
        title: changes.title ?? post.title,
        markdown: changes.markdown ?? post.markdown,
        categories,
      }),
    )
    const finalTopicIds = getFinalPostCategoryTopicIds(post, changes, categories)
    const existingCategoryCount = await getPostCategoryStandingCount(post.id, options)
    await validatePostCategories(
      creator,
      membershipPlan,
      {
        ...changes,
        title: changes.title ?? post.title,
        markdown: changes.markdown ?? post.markdown,
        categories,
      },
      {
        standingCounts: {
          existing: existingCategoryCount,
          final: finalHashtagKeys.size + finalTopicIds.size,
        },
      },
    )
  }
}

function getFinalPostCategoryTopicIds(
  post: Post,
  changes: UpdatePostChanges,
  categories: NonNullable<UpdatePostChanges['categories']>,
): Set<string> {
  const structuredDataTopicIds =
    post.post_type === 'experience'
      ? (((changes.structured_data ?? post.structured_data) as { topic_ids?: string[] } | null)
          ?.topic_ids ?? [])
      : []
  return new Set([
    ...structuredDataTopicIds,
    ...categories.flatMap(category => (category.type === 'topic' ? [category.topic_id] : [])),
  ])
}
