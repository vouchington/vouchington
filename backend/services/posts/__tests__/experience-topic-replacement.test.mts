import { describe, expect, it } from 'vitest'
import {
  createRandomString,
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestCard,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { getPostExperienceTopicIdsForTest } from '@voucha/test-helpers/post-experience-topics'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { postContentLimitsConfig } from '@services/post-content-limits'
import { manualTagLimitConfig } from '@services/tag-limits'
import { createPost } from '../create.mts'
import { updatePost } from '../update.mts'

function makeStructuredData(topicIds: string[]) {
  return {
    attempt: 'apply',
    application_date: '2026-03-15',
    currency: 'usd',
    topic_ids: topicIds,
    result: 'approved',
    credit_score_range: '740-799',
  }
}

describe('experience topic replacement', () => {
  it('replaces a full set of experience topics with the new set', async () => {
    const creator = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const restoreContentLimits = overrideDynamicConfigFieldsForTest(postContentLimitsConfig, {
      experience_topic_ids_max_items: 20,
    })
    const restoreTagLimits = overrideDynamicConfigFieldsForTest(manualTagLimitConfig, {
      free: 20,
      just_joined: 20,
    })
    try {
      const topicIds = await Promise.all(
        Array.from({ length: 21 }, () => insertTestCard({ createdById: creator.id })),
      )
      const [replacementId, ...fullSet] = topicIds
      const post = await createPost(creator, WEB_PROVENANCE, {
        post_type: 'experience',
        title: `Full experience topic set ${createRandomString(8)}`,
        experience_template_key: 'credit_card',
        structured_data: makeStructuredData(fullSet),
      })

      await updatePost(creator, post!, {
        experience_template_key: 'credit_card',
        structured_data: makeStructuredData([replacementId!]),
      })

      expect(await getPostExperienceTopicIdsForTest(post!.id)).toEqual([replacementId])
    } finally {
      restoreTagLimits()
      restoreContentLimits()
    }
  })
})
