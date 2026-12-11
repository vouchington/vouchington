import assert from 'http-assert'
import type { PrivateUser } from '@services/users/types'
import {
  validateExperienceSubmission,
  type SavedExperienceFields,
} from '@services/experiences/validate-submission'
import { getTopicsByAnyBatch } from '@services/topics/get-batch'
import { getPostContentLimitsConfig } from '@services/post-content-limits'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { assertWithinTagAddLimit, assertManualCategoryInputLimit } from '@services/tag-limits'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import type { QueryOptions } from '@data-stores/psql/types'
import type { Post, UpdatePostChanges } from '../types.mts'

export async function assertValidExperienceUpdate(
  creator: PrivateUser,
  membershipPlan: ContributionLimitMembershipPlan,
  post: Post,
  changes: UpdatePostChanges,
  options: QueryOptions,
) {
  assert(
    post.post_type === 'experience',
    422,
    'structured_data can only be updated on experience posts',
  )
  assert(
    changes.structured_data !== undefined && changes.experience_template_key !== undefined,
    422,
    'experience_template_key and structured_data must be updated together',
  )
  const { experience_topic_ids_max_items } = getPostContentLimitsConfig()
  const previous =
    post.experience_template_key === changes.experience_template_key
      ? (post.structured_data as SavedExperienceFields | undefined)
      : undefined
  const topicIds = validateExperienceSubmission(
    changes.experience_template_key,
    changes.structured_data,
    experience_topic_ids_max_items,
    previous,
  )
  const topics = await getTopicsByAnyBatch(topicIds, options)
  for (const [i, topic] of topics.entries()) assert(topic, 422, `Topic not found: ${topicIds[i]}`)
  assert(
    changes.experience_template_key === null ||
      topics[0]?.experience_template_key === changes.experience_template_key ||
      previous?.topic_ids?.[0] === topicIds[0],
    422,
    'The experience template must match the primary topic',
  )

  // This is a full replacement. Pass no subject to validate the final count without double-counting existing tags.
  const postTopicRelation = getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    objectType: 'topic',
    predicate: 'category',
  })
  assertManualCategoryInputLimit(topicIds.length)
  await assertWithinTagAddLimit(creator, membershipPlan, postTopicRelation, null, topicIds.length)
}
