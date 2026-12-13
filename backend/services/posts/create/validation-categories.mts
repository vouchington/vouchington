import type { PrivateUser } from '@services/users/types'
import type { CreatePostInput } from '../types.mts'
import assert from 'http-assert'
import { isUUID } from '@modules/utils'
import { getEntityRelationMetadataOrThrow } from '@services/entity-relations/metadata'
import { getTopicsByAnyBatch } from '@services/topics/get-batch'
import type { Topic } from '@services/topics/types'
import {
  assertWithinStandingTagLimit,
  assertWithinTagAddLimit,
  assertManualCategoryInputLimit,
} from '@services/tag-limits'
import type { ContributionLimitMembershipPlan } from '@services/contribution-gating/limit-types'
import { getPostHashtagKeys } from '../hashtags.mts'
import { normalizeHashtag } from '@ts-shared/utils'
import type { QueryOptions } from '@data-stores/psql/types'

export async function validatePostCategories(
  creator: PrivateUser,
  membershipPlan: ContributionLimitMembershipPlan,
  updates: CreatePostInput,
  options: {
    experienceTopicIds?: ReadonlySet<string>
    loadedTopics?: ReadonlyMap<string, Topic | null | undefined>
    standingCounts?: { existing: number; final: number }
    queryOptions?: QueryOptions
  } = {},
): Promise<void> {
  if (updates.categories !== undefined) {
    assert(Array.isArray(updates.categories), 422, 'categories must be an array')
    assertManualCategoryInputLimit(updates.categories.length)
  }
  const topicIds = new Set<string>()
  for (const category of updates.categories ?? []) {
    assert(category && typeof category === 'object', 422, 'Invalid category')
    if (category.type === 'topic') {
      assert(
        typeof category.topic_id === 'string' && isUUID(category.topic_id),
        422,
        'Invalid topic category',
      )
      topicIds.add(category.topic_id)
    } else {
      assert(
        category.type === 'hashtag' &&
          typeof category.hashtag === 'string' &&
          normalizeHashtag(category.hashtag),
        422,
        'Invalid hashtag category',
      )
    }
  }
  const topicIdArray = [...topicIds]
  const missingTopicIds = topicIdArray.filter(id => !options.loadedTopics?.has(id))
  const activeTopics = await getTopicsByAnyBatch(missingTopicIds, options.queryOptions)
  const loadedTopics = new Map(options.loadedTopics)
  for (const [index, topicId] of missingTopicIds.entries()) {
    loadedTopics.set(topicId, activeTopics[index])
  }
  for (const topicId of topicIdArray) {
    assert(
      loadedTopics.get(topicId)?.id === topicId,
      422,
      'Topic category must reference an active topic',
    )
  }
  const relation = getEntityRelationMetadataOrThrow({
    subjectType: 'post',
    objectType: 'topic',
    predicate: 'category',
  })
  if (options.standingCounts) {
    assertWithinStandingTagLimit(
      creator,
      membershipPlan,
      options.standingCounts.existing,
      options.standingCounts.final,
    )
    return
  }
  const incomingCount =
    new Set([...topicIds, ...(options.experienceTopicIds ?? [])]).size +
    (await getPostHashtagKeys(updates)).length
  assertManualCategoryInputLimit(incomingCount)
  await assertWithinTagAddLimit(creator, membershipPlan, relation, null, incomingCount)
}
