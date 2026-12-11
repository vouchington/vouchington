import { POSTING_COOLDOWN, POST_WRITE_SERIALIZATION_CONFLICT } from '@modules/on-error/error-codes'
import { rateLimitConfig } from '@services/user-rate-limits/config'
import { createTestMembership, createTestUserWithAge, insertTestTopic } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { describe, expect, it } from 'vitest'

async function discussionRequest() {
  const user = await createTestUserWithAge(400 * 86_400_000)
  await createTestMembership({ user_id: user.id, plan: 'plus' })
  const topicId = await insertTestTopic({
    name: `Cooldown topic ${user.id}`,
    slug: `cooldown-topic-${user.id}`,
    createdById: user.id,
  })
  const request = createRequest()
  await request.authenticateAs({ ...user, membership_plan: 'plus' })
  const body = {
    post_type: 'discussion',
    title: 'Discussion about a topic',
    markdown: 'A discussion about this topic.',
    categories: [{ type: 'topic', topic_id: topicId }],
  }
  return { request, body }
}

describe('POST /api/v1/posts posting cooldown', () => {
  it('returns the cooldown and matching retry time after a discussion on the same topic', async () => {
    const restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
      discussion_tier3_gap_seconds: 600,
    })
    try {
      const { request, body } = await discussionRequest()
      const submit = async () => {
        const response = await request.post('/api/v1/posts').send(body)
        if (response.status === 409 && response.body.code === POST_WRITE_SERIALIZATION_CONFLICT)
          return request.post('/api/v1/posts').send(body)
        return response
      }
      expect((await submit()).status).toBe(201)
      const response = await submit()
      expect(response.status).toBe(429)
      expect(response.body).toMatchObject({
        code: POSTING_COOLDOWN,
        retry_after_seconds: expect.toSatisfy(
          (seconds: number) => Number.isInteger(seconds) && seconds > 0 && seconds <= 600,
        ),
      })
      expect(response.headers['retry-after']).toBe(String(response.body.retry_after_seconds))
    } finally {
      restoreConfig()
    }
  })

  it('admits only one of two concurrent discussions for the same topic', async () => {
    const restoreConfig = overrideDynamicConfigFieldsForTest(rateLimitConfig, {
      post_type_cooldowns_enabled: true,
    })
    try {
      const { request, body } = await discussionRequest()
      const responses = await Promise.all([
        request.post('/api/v1/posts').send(body),
        request.post('/api/v1/posts').send({ ...body, title: 'Another discussion on the topic' }),
      ])
      expect(responses.filter(response => response.status === 201)).toHaveLength(1)
      const rejected = responses.find(response => response.status !== 201)!
      expect(rejected).toMatchObject(
        rejected.status === 429
          ? { status: 429, body: { code: POSTING_COOLDOWN } }
          : { status: 409 },
      )
      await request.post('/api/v1/posts').send(body).expect(429)
    } finally {
      restoreConfig()
    }
  })
})
