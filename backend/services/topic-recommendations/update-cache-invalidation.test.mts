import { describe, expect, it } from 'vitest'
import { createTestUser, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createTestTopicRecommendation } from '@voucha/test-helpers/topic-recommendation-fixtures'
import { getPostByAnyCached } from '@services/posts/get-cached'
import { prepareTopicRecommendation } from './create-topic-recommendation.mts'
import { updateTopicRecommendation } from './update-topic-recommendation.mts'

describe('topic recommendation update cache invalidation', () => {
  it('invalidates cached post data when updating a pending recommendation', async () => {
    const user = await createTestUser()
    const suffix = crypto.randomUUID()
    const originalTitle = `Original Cached Title ${suffix}`
    const updatedTitle = `Updated Cached Title ${suffix}`

    const recommendation = await createTestTopicRecommendation(
      prepareTopicRecommendation,
      user,
      WEB_PROVENANCE,
      {
        markdown: 'Initial recommendation rationale.',
        topic_title: originalTitle,
        topic_slug: `cached-rec-${suffix}`,
      },
    )

    const before = await getPostByAnyCached(recommendation.id)
    expect(before?.topic_recommendation?.topic_title).toBe(originalTitle)

    await updateTopicRecommendation(user, recommendation, {
      topic_title: updatedTitle,
    })

    const after = await getPostByAnyCached(recommendation.id)
    expect(after?.topic_recommendation?.topic_title).toBe(updatedTitle)
  })
})
