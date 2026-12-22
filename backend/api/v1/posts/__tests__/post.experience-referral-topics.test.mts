import { describe, expect, it } from 'vitest'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestReferralProgram,
  insertTestTopic,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'

describe('GET /api/v1/posts/:idOrSlug experience referral topics', () => {
  it('includes only referral topics for both web and native clients', async () => {
    const user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const slug = `experience-topic-${crypto.randomUUID()}`
    const topicId = await insertTestTopic({ name: slug, slug, createdById: user.id })
    const referralId = await insertTestReferralProgram({ createdById: user.id })
    const request = createRequest()
    await request.authenticateAs(user)
    const result = await request
      .post('/api/v1/posts')
      .send({
        post_type: 'experience',
        title: 'My referral credit posted',
        markdown: 'The referral credit appeared on the statement.',
        structured_data: {
          topic_ids: [topicId, referralId],
          outcome_text: 'The credit posted',
          application_date: '2026-06-01',
        },
      })
      .expect(201)

    const path = `/api/v1/posts/${result.body.post.id}`
    const web = await request.get(path).expect(200)
    expect(web.body.post.experience_referral_topics).toEqual([
      expect.objectContaining({ id: referralId, topic_type: 'referral_program' }),
    ])

    request.setClientInfo({
      'x-voucha-client': 'swift',
      'x-voucha-platform': 'ios',
      'x-voucha-app-version': 'test',
    })
    const native = await request.get(path).expect(200)
    expect(native.body.post.post_type).toBe('experience')
    expect(native.body.post.experience_referral_topics).toEqual(
      web.body.post.experience_referral_topics,
    )
  })
})
