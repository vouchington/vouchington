import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestTopic,
} from '@voucha/test-helpers'
import { readTestExperienceRow } from '@voucha/test-helpers/entities/experiences'
import { getTopicExperienceInsights } from '@services/experiences/insights'
import { topicExperienceInsightsConfig } from '@services/experiences/insights-config'
import { approveTestPost } from '@voucha/test-helpers/entities/post-clearance'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { write } from '@data-stores/psql'

describe('experience submission', () => {
  it('publishes a neutral month-only experience on an untemplated topic with another tag', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const [primary, tag] = await Promise.all([
      insertTestTopic({
        name: `Terminal multiplexer ${author.id}`,
        slug: `terminal-multiplexer-${crypto.randomUUID()}`,
        createdById: author.id,
      }),
      insertTestTopic({
        name: `Coding assistant ${author.id}`,
        slug: `coding-assistant-${crypto.randomUUID()}`,
        createdById: author.id,
      }),
    ])
    const request = createRequest()
    await request.authenticateAs(author)
    const created = await request.post('/api/v1/posts').send({
      post_type: 'experience',
      title: 'Running coding agents in a multiplexer',
      markdown: 'I could keep the two sessions open while changing branches.',
      experience_template_key: null,
      structured_data: {
        topic_ids: [primary, tag],
        outcome_text: 'Both sessions stayed open',
        application_date: '2026-11-01',
        occurred_precision: 'month',
      },
    })

    expect({ status: created.status, body: created.body }).toMatchObject({ status: 201 })
    expect(created.body.post).toMatchObject({
      post_type: 'experience',
      experience_template_key: null,
      structured_data: {
        topic_ids: [primary, tag],
        occurred_precision: 'month',
        outcome_text: 'Both sessions stayed open',
      },
    })
    expect(await readTestExperienceRow(created.body.post.id)).toEqual({
      template_key: null,
      outcome: null,
      occurred_on: '2026-11-01',
      occurred_precision: 'month',
      details: {},
    })
  })

  it('selects the employer template by facet on a generic topic', async () => {
    const admin = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { administrator: true })
    const request = createRequest()
    await request.authenticateAs(admin)
    const topic = await request
      .post('/api/v1/topics')
      .send({
        name: `Example studio ${admin.id}`,
        slug: `example-studio-${crypto.randomUUID()}`,
        experience_template_key: 'employer',
      })
      .expect(201)
    expect(topic.body.topic).toMatchObject({
      topic_type: 'topic',
      experience_template_key: 'employer',
    })
    const post = {
      post_type: 'experience',
      privacy: 'public',
      broadcast: 'everyone',
      title: 'Applied to join a small studio',
      markdown: 'I received an offer after the second interview.',
      experience_template_key: 'employer',
      structured_data: {
        topic_ids: [topic.body.topic.id],
        attempt: 'apply',
        result: 'offer',
        application_date: '2026-11-12',
      },
    }
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const authorRequest = createRequest()
    await authorRequest.authenticateAs(author)
    const mismatch = await authorRequest.post('/api/v1/posts').send({
      ...post,
      experience_template_key: 'university',
      structured_data: { ...post.structured_data, result: 'approved' },
    })
    expect({ status: mismatch.status, body: mismatch.body }).toMatchObject({ status: 422 })
    const created = await authorRequest.post('/api/v1/posts').send(post)
    expect({ status: created.status, body: created.body }).toMatchObject({ status: 201 })
    expect(created.body.post).toMatchObject({
      experience_template_key: 'employer',
      structured_data: { attempt: 'apply', result: 'offer', occurred_precision: 'day' },
    })

    const freeForm = {
      topic_ids: [topic.body.topic.id],
      outcome_text: 'I learned more about the role',
      application_date: '2026-11-12',
    }
    const neutral = await authorRequest
      .post('/api/v1/posts')
      .send({
        ...post,
        title: 'An informal tour of the studio',
        experience_template_key: null,
        structured_data: freeForm,
      })
      .expect(201)
    await authorRequest
      .patch(`/api/v1/posts/${neutral.body.post.id}`)
      .send({
        experience_template_key: null,
        structured_data: { ...freeForm, outcome_text: 'I learned more about the team' },
      })
      .expect(200)
    await Promise.all([
      approveTestPost(created.body.post.id),
      approveTestPost(neutral.body.post.id),
    ])
    await topicExperienceInsightsConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(topicExperienceInsightsConfig, {
      row_cap: 1,
    })
    try {
      expect(await getTopicExperienceInsights(topic.body.topic.id)).toMatchObject({
        total_count: 1,
        outcome_counts: { offer: 1 },
      })
    } finally {
      restore()
    }

    await write(
      `/* simulate unknown migrated experience fields */ UPDATE experiences
        SET attempt_key = NULL, occurred_on = NULL, occurred_precision = NULL WHERE post_id = $1::uuid`,
      [created.body.post.id],
    )
    await authorRequest
      .patch(`/api/v1/posts/${created.body.post.id}`)
      .send({
        title: 'My studio interview',
        experience_template_key: 'employer',
        structured_data: { topic_ids: [topic.body.topic.id], result: 'offer' },
      })
      .expect(200)
    expect(await readTestExperienceRow(created.body.post.id)).toMatchObject({
      occurred_on: null,
      occurred_precision: null,
    })

    authorRequest.setClientInfo({ 'x-voucha-client': 'swift', 'x-voucha-platform': 'ios' })
    const native = await authorRequest.get(`/api/v1/posts/${created.body.post.id}`).expect(200)
    expect(native.body.post).toMatchObject({ post_type: 'discussion', markdown: post.markdown })
    expect(native.body.post).not.toHaveProperty('structured_data')
    expect(native.body.post).not.toHaveProperty('experience_template_key')
    expect(native.body.post).not.toHaveProperty('data_point_vertical')
  })
})
