import { POSTING_COOLDOWN } from '@modules/on-error/error-codes'
import { createPost } from '@services/posts/create'
import { getPostByAny } from '@services/posts/get'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import { createTestTopic, createTestUserWithAge, WEB_PROVENANCE } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'

describe('review rating replacement', () => {
  it('keeps every old rating on cooldown and replaces a full set atomically when allowed', async () => {
    const restore = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: false,
      review_tier2_gap_seconds: 600,
    })
    try {
      const user = await createTestUserWithAge(400 * 86_400_000)
      const topics = await Promise.all(Array.from({ length: 6 }, () => createTestTopic({ user })))
      const review = (ratings: Array<{ topic_id: string; rating: number }>) =>
        createPost(user, WEB_PROVENANCE, {
          post_type: 'review',
          markdown:
            'This review provides detailed observations about the product, including its strengths and weaknesses. It describes the experience and gives readers useful context about the tradeoffs. The practical results improved with continued use over time.',
          review_topic_ratings: ratings,
        })
      await review([{ topic_id: topics[5]!.id, rating: 4 }])
      const originals = topics
        .slice(0, 5)
        .map((topic, index) => ({ topic_id: topic.id, rating: index + 1 }))
      const post = await review(originals)
      const expected_ratings = originals.map((rating, order_index) => ({ ...rating, order_index }))
      const request = createRequest()
      await request.authenticateAs(user)
      const ratings = [...originals.slice(0, 4), { topic_id: topics[5]!.id, rating: 5 }].map(
        (rating, order_index) => ({ ...rating, order_index }),
      )
      await request.put(`/api/v1/posts/${post.id}/ratings`).send({ ratings }).expect(422)
      const enable = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
        post_type_cooldowns_enabled: true,
      })
      try {
        const response = await request
          .put(`/api/v1/posts/${post.id}/ratings`)
          .send({ ratings, expected_ratings })
          .expect(429)
        expect(response.body.code).toBe(POSTING_COOLDOWN)
        const unchanged = await getPostByAny(post.id, { readOnly: false })
        expect(unchanged?.review_topic_ratings?.map(rating => rating.topic_id).toSorted()).toEqual(
          originals.map(rating => rating.topic_id).toSorted(),
        )
      } finally {
        enable()
      }
      await request
        .put(`/api/v1/posts/${post.id}/ratings`)
        .send({ ratings: ratings.map(rating => ({ ...rating, rating: 1 })), expected_ratings })
        .expect(422)
      const afterInvalid = await getPostByAny(post.id, { readOnly: false })
      expect(afterInvalid?.review_topic_ratings?.map(rating => rating.topic_id).toSorted()).toEqual(
        originals.map(rating => rating.topic_id).toSorted(),
      )
      await request
        .put(`/api/v1/posts/${post.id}/ratings`)
        .send({ ratings, expected_ratings })
        .expect(204)
      const saved = await getPostByAny(post.id, { readOnly: false })
      expect(saved?.review_topic_ratings?.map(rating => rating.topic_id).toSorted()).toEqual(
        ratings.map(rating => rating.topic_id).toSorted(),
      )
      const staleResponse = await request
        .put(`/api/v1/posts/${post.id}/ratings`)
        .send({ ratings: expected_ratings, expected_ratings })
        .expect(409)
      expect(staleResponse.body.message).toContain('Refresh')
      const afterStale = await getPostByAny(post.id, { readOnly: false })
      expect(afterStale?.review_topic_ratings?.map(rating => rating.topic_id).toSorted()).toEqual(
        ratings.map(rating => rating.topic_id).toSorted(),
      )
    } finally {
      restore()
    }
  })
})
