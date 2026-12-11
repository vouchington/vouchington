import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createPost } from '@services/posts/create'
import { rejectQuery } from '@voucha/test-helpers/injected-failures'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import {
  deleteTestHouseholdMembership,
  insertTestHousehold,
} from '@voucha/test-helpers/entities/households'
import { softDeleteUser } from '@voucha/test-helpers/entities/users-lifecycle'
import { insertTestRewardsProgramStatus } from '@voucha/test-helpers/entities/rewards-program-statuses'
import { setTopicExperienceFacet } from '@services/topics/experience-facet'
import {
  approveTestPost,
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestCard,
  insertTestHouseholdMembership,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'

async function setupHousehold() {
  const [owner, member] = await Promise.all([
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
    createTestUserWithAge(CONTRIBUTING_USER_AGE_MS),
  ])
  const ownerRequest = createRequest()
  const memberRequest = createRequest()
  const [topicId] = await Promise.all([
    insertTestCard({ createdById: owner.id }),
    ownerRequest.authenticateAs(owner),
    memberRequest.authenticateAs(member),
  ])
  const created = await ownerRequest.post('/api/v1/households').send({}).expect(201)
  const householdId = created.body.household.id as string
  const membership = await insertTestHouseholdMembership({
    householdId,
    individualId: member.individual_id!,
  })
  const experience = {
    title: 'Card application',
    markdown: 'The application was approved.',
    experience_template_key: 'credit_card',
    structured_data: {
      topic_ids: [topicId],
      attempt: 'apply',
      result: 'approved',
      application_date: '2026-11-12',
      currency: 'usd',
      credit_score_range: '740-799',
    },
  }
  return { owner, member, ownerRequest, memberRequest, householdId, membership, experience }
}

describe('household experience subjects', () => {
  it.each(['card', 'rewards_program_status'] as const)(
    'adds the approved %s once alongside an existing historical record',
    async kind => {
      const { owner, member, ownerRequest, memberRequest, experience } = await setupHousehold()
      const [cardId] = experience.structured_data.topic_ids
      const topicId =
        kind === 'card' ? cardId : await insertTestRewardsProgramStatus({ createdById: owner.id })
      await setTopicExperienceFacet(topicId, 'credit_card', {})
      const payload = {
        ...experience,
        post_type: 'experience',
        subject_individual_id: member.individual_id,
        structured_data: { ...experience.structured_data, topic_ids: [topicId] },
      }
      const created = await ownerRequest.post('/api/v1/posts').send(payload).expect(201)
      const listPath = kind === 'card' ? '/api/v1/my/cards' : '/api/v1/my/rewards-program-statuses'
      const savePath = `/api/v1/my/experience-profile-records/${created.body.post.id}`
      const topicKey = `${kind}_topic_id`
      const inactiveKey = kind === 'card' ? 'closed_on' : 'expires_on'
      expect((await memberRequest.get(listPath).expect(200)).body.results).toEqual([])
      const old = await memberRequest
        .post(listPath)
        .send({ [topicKey]: topicId })
        .expect(201)
      await memberRequest
        .patch(`${listPath}/${old.body[kind].id}`)
        .send({ [inactiveKey]: '2025-01-01' })
        .expect(200)
      await memberRequest.put(savePath).expect(404)
      await ownerRequest.put(savePath).expect(200)
      await ownerRequest.put(savePath).expect(200)
      expect((await memberRequest.get(listPath).expect(200)).body.results).toEqual([
        expect.objectContaining({ [topicKey]: topicId, [inactiveKey]: '2025-01-01' }),
        expect.objectContaining({ [topicKey]: topicId, [inactiveKey]: null }),
      ])
      expect((await ownerRequest.get(listPath).expect(200)).body.results).toEqual([])
    },
  )

  it('denies delegated financial profile access when a member deletes their account', async () => {
    const { member, ownerRequest, experience } = await setupHousehold()
    const subject = { subject_individual_id: member.individual_id }
    const created = await ownerRequest
      .post('/api/v1/posts')
      .send({ ...experience, ...subject, post_type: 'experience' })
      .expect(201)
    await softDeleteUser(member.id)
    await ownerRequest.get('/api/v1/my/financial-profile').query(subject).expect(404)
    await ownerRequest
      .put('/api/v1/my/financial-profile')
      .query({ experience_post_id: created.body.post.id })
      .send({ credit_score_range: '740-799' })
      .expect(404)
  })

  it('rejects profile saves while the subject membership is being removed', async () => {
    const { member, ownerRequest, membership, experience } = await setupHousehold()
    const created = await ownerRequest
      .post('/api/v1/posts')
      .send({ ...experience, subject_individual_id: member.individual_id, post_type: 'experience' })
      .expect(201)
    await withPostgresTransactionForTest(async query => {
      await deleteTestHouseholdMembership(membership.id, { query })
      await ownerRequest
        .put(`/api/v1/my/experience-profile-records/${created.body.post.id}`)
        .expect(409)
      await ownerRequest
        .put('/api/v1/my/financial-profile')
        .query({ experience_post_id: created.body.post.id })
        .send({ credit_score_range: '740-799' })
        .expect(409)
    })
  })

  it('prefills and saves the selected member profile, and keeps the subject private', async () => {
    const { owner, member, ownerRequest, memberRequest, experience } = await setupHousehold()
    const subject = { individual_id: member.individual_id, name: member.username }
    const subjectQuery = { subject_individual_id: member.individual_id }
    await memberRequest
      .put('/api/v1/my/financial-profile')
      .send({ credit_score_range: '670-739' })
      .expect(200)
    const options = await ownerRequest.get('/api/v1/my/experience-subjects').expect(200)
    expect(options.body.subjects).toEqual([subject])
    expect(options.headers['cache-control']).toBe('private, no-store')
    const prefill = await ownerRequest
      .get('/api/v1/my/financial-profile')
      .query(subjectQuery)
      .expect(200)
    expect(prefill.body.financial_profile).toMatchObject({
      individual_id: member.individual_id,
      credit_score_range: '670-739',
    })
    const created = await ownerRequest
      .post('/api/v1/posts')
      .send({
        post_type: 'experience',
        ...experience,
        ...subjectQuery,
      })
      .expect(201)
    expect(created.body.post.created_by_id).toBe(owner.id)
    expect(created.body.post).not.toHaveProperty('subject_individual_id')
    const postId = created.body.post.id as string
    const postPath = `/api/v1/posts/${postId}`
    const profileTarget = { experience_post_id: postId }
    const profileUpdate = { credit_score_range: '740-799' }
    await memberRequest
      .put('/api/v1/my/financial-profile')
      .query(profileTarget)
      .send(profileUpdate)
      .expect(404)
    await ownerRequest
      .put('/api/v1/my/financial-profile')
      .query(profileTarget)
      .send(profileUpdate)
      .expect(200)
    const [ownerProfile, memberProfile] = await Promise.all([
      ownerRequest.get('/api/v1/my/financial-profile').expect(200),
      memberRequest.get('/api/v1/my/financial-profile').expect(200),
    ])
    expect(ownerProfile.body.financial_profile).toBeNull()
    expect(memberProfile.body.financial_profile.credit_score_range).toBe('740-799')
    await approveTestPost(postId)
    const admin = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { administrator: true })
    const adminRequest = createRequest()
    await adminRequest.authenticateAs(admin)
    const [authorView, adminView, memberView, publicView] = await Promise.all([
      ownerRequest.get(postPath).expect(200),
      adminRequest.get(postPath).expect(200),
      memberRequest.get(postPath).expect(200),
      createRequest().get(postPath).expect(200),
    ])
    expect(authorView.body.experience_subject).toEqual({ ...subject, is_self: false })
    expect(adminView.body.experience_subject).toEqual({ ...subject, is_self: false })
    expect(memberView.body).not.toHaveProperty('experience_subject')
    expect(publicView.body).not.toHaveProperty('experience_subject')
  })

  it('allows a member to report their own experience and refuses another member as subject', async () => {
    const { owner, member, memberRequest, experience } = await setupHousehold()
    const payload = { ...experience, post_type: 'experience' }
    const foreignSubject = { subject_individual_id: owner.individual_id }
    await memberRequest.get('/api/v1/my/financial-profile').query(foreignSubject).expect(404)
    await memberRequest
      .post('/api/v1/posts')
      .send({ ...payload, ...foreignSubject })
      .expect(404)
    const created = await memberRequest.post('/api/v1/posts').send(payload).expect(201)
    const detail = await memberRequest.get(`/api/v1/posts/${created.body.post.id}`).expect(200)
    expect(detail.body.experience_subject).toMatchObject({
      individual_id: member.individual_id,
      is_self: true,
    })
  })

  it.each([
    [
      'fk_experiences__subject_household_member_id',
      409,
      'Experience subject is no longer in your household',
    ],
    ['fk_experiences__subject_individual_id', 422, 'Image not found or not complete'],
  ] as const)(
    'rolls back a new post when %s rejects the subject write',
    async (constraint, status, message) => {
      const { owner, member, ownerRequest, experience } = await setupHousehold()
      const storageError = Object.assign(new Error('Experience subject foreign key rejected'), {
        code: '23503',
        constraint,
      })
      let postId: unknown
      await withPostgresTransactionForTest(async transaction => {
        const query = rejectQuery(
          transaction,
          (statement, values) => {
            if (!statement.startsWith('/* persistExperience */')) return false
            postId = values[0]
            return true
          },
          storageError,
        )
        const creation = createPost(
          owner,
          WEB_PROVENANCE,
          { ...experience, post_type: 'experience', subject_individual_id: member.individual_id! },
          null,
          { query },
        )

        await expect(creation).rejects.toMatchObject({ status, message })
      })
      assert(typeof postId === 'string')
      await ownerRequest.get(`/api/v1/posts/${postId}`).expect(404)
    },
  )

  it.each([
    ['membership', false, 404],
    ['household', false, 404],
    ['membership', true, 200],
  ] as const)(
    'clears the private subject when the %s is removed (another household: %s)',
    async (removal, otherHousehold, prefillStatus) => {
      const { owner, member, ownerRequest, memberRequest, householdId, membership, experience } =
        await setupHousehold()
      const individualId = member.individual_id!
      const subjectQuery = { subject_individual_id: individualId }
      const created = await ownerRequest
        .post('/api/v1/posts')
        .send({ post_type: 'experience', ...experience, ...subjectQuery })
        .expect(201)
      if (otherHousehold) {
        const { id } = await insertTestHousehold(owner.id)
        await insertTestHouseholdMembership({ householdId: id, individualId })
      }
      const postPath = `/api/v1/posts/${created.body.post.id}`
      const householdPath = `/api/v1/households/${householdId}`
      await ownerRequest
        .delete(
          removal === 'membership'
            ? `${householdPath}/memberships/${membership.id}`
            : householdPath,
        )
        .expect(204)
      await ownerRequest
        .get('/api/v1/my/financial-profile')
        .query(subjectQuery)
        .expect(prefillStatus)
      await ownerRequest
        .put('/api/v1/my/financial-profile')
        .query({ experience_post_id: created.body.post.id })
        .send({ credit_score_range: '740-799' })
        .expect(404)
      const [detail, memberProfile] = await Promise.all([
        ownerRequest.get(postPath).expect(200),
        memberRequest.get('/api/v1/my/financial-profile').expect(200),
      ])
      expect(detail.body.experience_subject).toBeNull()
      expect(memberProfile.body.financial_profile).toBeNull()
    },
  )
})
