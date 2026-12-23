import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestTopic,
} from '@voucha/test-helpers'
import {
  insertTestExperience,
  readTestExperienceRow,
} from '@voucha/test-helpers/entities/experiences'
import { getTopicExperienceInsights } from '@services/experiences/insights'
import { topicExperienceInsightsConfig } from '@services/experiences/insights-config'
import { approveTestPost } from '@voucha/test-helpers/entities/post-clearance'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'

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

    authorRequest.setClientInfo({ 'x-voucha-client': 'swift', 'x-voucha-platform': 'ios' })
    const native = await authorRequest.get(`/api/v1/posts/${created.body.post.id}`).expect(200)
    expect(native.body.post).toMatchObject({
      post_type: 'experience',
      markdown: post.markdown,
      experience_template_key: 'employer',
      structured_data: { topic_ids: [topic.body.topic.id], attempt: 'apply', result: 'offer' },
      experience_series_neighbors: { previous: [], next: [] },
    })
  })

  it('requires an attempt and a date when a report stored without them is edited', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const card = await insertTestTopic({
      name: `Travel card ${author.id}`,
      slug: `travel-card-${crypto.randomUUID()}`,
      createdById: author.id,
    })
    const postId = await insertTestExperience({
      title: 'Approved for a travel card',
      slug: `approved-travel-card-${crypto.randomUUID()}`,
      createdById: author.id,
      topicId: card,
      result: 'approved',
    })
    expect(await readTestExperienceRow(postId)).toMatchObject({
      occurred_on: null,
      details: expect.not.objectContaining({ attempt: expect.anything() }),
    })
    const request = createRequest()
    await request.authenticateAs(author)
    const complete = {
      topic_ids: [card],
      attempt: 'apply',
      result: 'approved',
      application_date: '2026-11-12',
    }
    const edit = (structuredData: object) =>
      request
        .patch(`/api/v1/posts/${postId}`)
        .send({ experience_template_key: 'credit_card', structured_data: structuredData })

    await edit({ ...complete, attempt: undefined }).expect(422)
    await edit({ ...complete, application_date: undefined }).expect(422)
    await edit(complete).expect(200)
  })
})
