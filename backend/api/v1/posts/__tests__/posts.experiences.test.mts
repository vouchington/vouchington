import { insertTestExperience } from '@voucha/test-helpers/entities/experiences'
import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { validateApiResponseContract } from '@voucha/test-helpers/api-response-contract'
import {
  insertTestCard,
  insertTestBankAccount,
  createTestUserWithAge,
  CONTRIBUTING_USER_AGE_MS,
  getEntityRelation,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('posts.experiences', () => {
  let user: PrivateUser
  let cardTopicId: string
  let bankAccountTopicId: string

  beforeAll(async () => {
    user = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    cardTopicId = await insertTestCard({ createdById: user.id })
    bankAccountTopicId = await insertTestBankAccount({ createdById: user.id })
  })

  it('narrows experience search by result and credit score together', async () => {
    const suffix = crypto.randomUUID()
    const approvedId = await insertTestExperience({
      title: `Filter approved ${suffix}`,
      slug: `filter-approved-${suffix}`,
      createdById: user.id,
      topicId: cardTopicId,
      result: 'approved',
      creditScoreRange: '740-799',
    })
    await insertTestExperience({
      title: `Filter denied ${suffix}`,
      slug: `filter-denied-${suffix}`,
      createdById: user.id,
      topicId: cardTopicId,
      result: 'denied',
      creditScoreRange: '580-669',
    })
    const response = await createRequest()
      .get('/api/v1/posts')
      .query({
        experience_topic: cardTopicId,
        creator: user.id,
        experience_result: 'approved',
        experience_credit_score_range: '740-799',
      })
      .expect(200)
    expect(response.body.results.map((row: { id: string }) => row.id)).toEqual([approvedId])
    // Validate the streamed envelope independently of the shared Post entity contract.
    expect(
      validateApiResponseContract('GET:/api/v1/posts', { ...response.body, posts: {} }),
    ).toBeNull()
    expect(response.body.post_experience_facts).toEqual({
      [approvedId]: {
        outcome: 'approved',
        outcome_text: null,
        occurred_on: null,
        occurred_precision: null,
      },
    })
    const empty = await createRequest()
      .get('/api/v1/posts')
      .query({
        experience_topic: cardTopicId,
        creator: user.id,
        experience_result: 'denied',
        experience_credit_score_range: '740-799',
      })
      .expect(200)
    expect(empty.body.results).toEqual([])
  })

  it.each([
    { experience_result: 'not-a-result' },
    { experience_credit_score_range: 'not-a-range' },
  ])('rejects unsupported experience filter values: %j', async query => {
    await createRequest().get('/api/v1/posts').query(query).expect(422)
  })

  const makeCreditCardPayload = (topicId: string) => ({
    post_type: 'experience',
    title: 'Chase Sapphire Preferred approval',
    markdown: 'Got approved!',
    experience_template_key: 'credit_card',
    structured_data: {
      vertical: 'credit_card',
      schema_version: 1,
      currency: 'usd',
      topic_ids: [topicId],
      result: 'approved',
      credit_score_range: '740-799',
      stated_income_range: {
        minimum: { amount: 7_500_000, currency: 'usd' },
        maximum: { amount: 10_000_000, currency: 'usd' },
      },
      hard_inquiries_12m: 2,
      cards_opened_24m: 3,
      credit_limit: { amount: 1_500_000, currency: 'usd' },
      application_method: 'online',
      application_date: '2026-03-15',
    },
  })

  const makeBankAccountPayload = () => ({
    post_type: 'experience',
    title: 'Chase checking account approval',
    markdown: 'Applied and got approved.',
    experience_template_key: 'bank_account',
    structured_data: {
      vertical: 'bank_account',
      schema_version: 1,
      currency: 'usd',
      topic_ids: [bankAccountTopicId],
      result: 'approved',
      account_type: 'checking',
      credit_score_range: '670-739',
      bonus_amount: { amount: 30_000, currency: 'usd' },
      bonus_requirements: 'Set up direct deposit within 90 days',
      direct_deposit_setup: false,
    },
  })

  describe('POST /api/v1/posts - experience with structured data', () => {
    it('creates a credit card experience post', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      const response = await request
        .post('/api/v1/posts')
        .send(makeCreditCardPayload(cardTopicId))
        .expect(201)

      const post = response.body.post
      expect(post.post_type).toBe('experience')
      expect(post.experience_template_key).toBe('credit_card')
      expect(post.structured_data.result).toBe('approved')
      expect(post.structured_data.credit_score_range).toBe('740-799')
      expect(post.structured_data.credit_limit).toEqual({ amount: 1_500_000, currency: 'usd' })
      expect(post.structured_data.application_method).toBe('online')
      expect(post.structured_data).not.toHaveProperty('schema_version')
      expect(post.structured_data).not.toHaveProperty('vertical')
      expect(
        await getEntityRelation('relation__post__category__topic', post.id, cardTopicId),
      ).toHaveLength(1)
    })

    it('creates a bank account experience post', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      const response = await request
        .post('/api/v1/posts')
        .send(makeBankAccountPayload())
        .expect(201)

      const post = response.body.post
      expect(post.post_type).toBe('experience')
      expect(post.experience_template_key).toBe('bank_account')
      expect(post.structured_data.result).toBe('approved')
      expect(post.structured_data.account_type).toBe('checking')
      expect(post.structured_data.bonus_amount).toEqual({ amount: 30_000, currency: 'usd' })
      expect(post.structured_data).not.toHaveProperty('schema_version')
    })

    it('returns 422 for invalid structured_data vertical', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request
        .post('/api/v1/posts')
        .send({
          ...makeCreditCardPayload(cardTopicId),
          experience_template_key: 'mortgage',
          structured_data: {
            vertical: 'mortgage',
            schema_version: 1,
            topic_ids: [cardTopicId],
            result: 'approved',
          },
        })
        .expect(422)
    })

    it('returns 422 for mismatched vertical in structured_data', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request
        .post('/api/v1/posts')
        .send({
          ...makeCreditCardPayload(cardTopicId),
          experience_template_key: 'credit_card',
          structured_data: {
            vertical: 'bank_account',
            schema_version: 1,
            topic_ids: [cardTopicId],
            result: 'approved',
          },
        })
        .expect(422)
    })

    it('returns 422 for invalid credit_card result', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      await request
        .post('/api/v1/posts')
        .send({
          ...makeCreditCardPayload(cardTopicId),
          structured_data: {
            vertical: 'credit_card',
            schema_version: 1,
            topic_ids: [cardTopicId],
            result: 'unknown_result',
            credit_score_range: '670-739',
          },
        })
        .expect(422)
    })

    it('returns 422 for missing required credit_score_range on credit card', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      const response = await request
        .post('/api/v1/posts')
        .send({
          ...makeCreditCardPayload(cardTopicId),
          structured_data: {
            vertical: 'credit_card',
            schema_version: 1,
            currency: 'usd',
            topic_ids: [cardTopicId],
            result: 'approved',
            // credit_score_range omitted
          },
        })
        .expect(422)
      expect(response.body).toMatchObject({
        code: 'STRUCTURED_DATA_FIELD_REQUIRED',
        field: 'credit_score_range',
      })
    })
  })

  describe('GET /api/v1/posts - filter by experience_template_key', () => {
    it('filters posts by experience_template_key=credit_card', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      // Create a credit card experience to ensure at least one exists
      await request.post('/api/v1/posts').send(makeCreditCardPayload(cardTopicId)).expect(201)

      const response = await request
        .get(`/api/v1/posts?experience_template_key=credit_card&creator=${user.id}`)
        .expect(200)

      expect(Array.isArray(response.body.results)).toBe(true)
      const postIds = response.body.results.map((r: { id: string }) => r.id)
      for (const id of postIds) {
        expect(response.body.posts[id].experience_template_key).toBe('credit_card')
      }
    })

    it('returns structured_data in post response', async () => {
      const request = createRequest()
      await request.authenticateAs(user)

      const createResponse = await request
        .post('/api/v1/posts')
        .send(makeCreditCardPayload(cardTopicId))
        .expect(201)

      const postId = createResponse.body.post.id

      const getResponse = await request
        .get(`/api/v1/posts?creator=${user.id}&post_types=experience`)
        .expect(200)

      expect(getResponse.body.posts[postId]).toBeDefined()
      expect(getResponse.body.posts[postId].structured_data).toBeDefined()
      expect(getResponse.body.posts[postId].experience_template_key).toBe('credit_card')
    })
  })
})
