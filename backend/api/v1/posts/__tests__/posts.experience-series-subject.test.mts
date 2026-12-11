import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestTopic,
} from '@voucha/test-helpers'
import {
  deleteTestHouseholdMembership,
  insertTestHousehold,
  insertTestHouseholdMembership,
} from '@voucha/test-helpers/entities/households'

describe('experience series subject', () => {
  it('keeps a follow-up on the anchor subject and rejects a cleared anchor', async () => {
    const [author, member] = await Promise.all([
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
      createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    ])
    const request = createRequest()
    await request.authenticateAs(author)
    const household = await insertTestHousehold(author.id)
    const membership = await insertTestHouseholdMembership({
      householdId: household.id,
      individualId: member.individual_id!,
    })
    const topic = await insertTestTopic({
      name: `Household series topic ${author.id}`,
      slug: `household-series-${author.id}`,
      createdById: author.id,
    })
    const experience = {
      post_type: 'experience',
      title: 'Application update',
      markdown: 'I received an update about the application.',
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic],
        outcome_text: 'Received an update',
        application_date: '2026-11-02',
      },
    }
    const delegated = { ...experience, subject_individual_id: member.individual_id }
    const self = await request.post('/api/v1/posts').send(experience).expect(201)
    const anchor = await request.post('/api/v1/posts').send(delegated).expect(201)
    const followUp = { follow_up_to_post_id: anchor.body.post.id }
    await request
      .post('/api/v1/posts')
      .send({ ...experience, ...followUp })
      .expect(422)
    await request
      .post('/api/v1/posts')
      .send({ ...delegated, follow_up_to_post_id: self.body.post.id })
      .expect(422)
    const next = await request
      .post('/api/v1/posts')
      .send({ ...delegated, ...followUp })
      .expect(201)

    await deleteTestHouseholdMembership(membership.id)
    const response = await request.get(`/api/v1/posts/${anchor.body.post.id}`).expect(200)
    expect(response.body.post.can_add_experience_follow_up).toBeUndefined()
    expect(response.body.experience_subject).toBeNull()
    expect(response.body.post.experience_series_neighbors.next).toMatchObject([
      { id: next.body.post.id },
    ])
    const nextResponse = await request.get(`/api/v1/posts/${next.body.post.id}`).expect(200)
    expect(nextResponse.body.experience_subject).toBeNull()
    await request
      .post('/api/v1/posts')
      .send({ ...experience, ...followUp })
      .expect(404)
  })
})
