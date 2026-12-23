import assert from 'node:assert/strict'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createPost } from '@services/posts/create'
import {
  rejectQuery,
  runBeforePostgresStatementForTest,
} from '@voucha/test-helpers/injected-failures'
import { withPostgresTransactionForTest } from '@voucha/test-helpers/postgres-transaction'
import { insertTestHousehold } from '@voucha/test-helpers/entities/households'
import { softDeleteUser } from '@voucha/test-helpers/entities/users-lifecycle'
import { setupHousehold } from '@voucha/test-helpers/experience-subject-fixtures'
import {
  approveTestPost,
  CONTRIBUTING_USER_AGE_MS,
  createTestUserWithAge,
  insertTestHouseholdMembership,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'

describe('household experience subjects', () => {
  it('uses the household relationship to label a member without a username', async () => {
    const { householdId, ownerRequest } = await setupHousehold()
    const unnamed = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS, { noUsername: true })
    await insertTestHouseholdMembership({
      householdId,
      individualId: unnamed.individual_id!,
      relationship: 'Spouse',
    })
    const response = await ownerRequest.get('/api/v1/my/experience-subjects').expect(200)
    expect(response.body.results).toContainEqual({
      individual_id: unnamed.individual_id,
      name: 'Spouse',
      awaiting_financial_access: true,
    })
  })

  it('denies delegated financial profile access when a member deletes their account', async () => {
    const { member, ownerRequest, experience, grantFinancialAccess } = await setupHousehold()
    await grantFinancialAccess()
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

  it.each(['card', 'financial profile'] as const)(
    'returns 409 without retrying an aborted %s save',
    async kind => {
      const { member, ownerRequest, experience, grantFinancialAccess } = await setupHousehold()
      await grantFinancialAccess()
      const created = await ownerRequest
        .post('/api/v1/posts')
        .send({
          ...experience,
          subject_individual_id: member.individual_id,
          post_type: 'experience',
        })
        .expect(201)
      const postId = created.body.post.id as string
      const marker =
        kind === 'card'
          ? '/* addApprovedExperienceToProfile:card */'
          : 'INSERT INTO individual_financial_profiles'
      const restore = runBeforePostgresStatementForTest(marker, async () => {
        throw Object.assign(new Error('Could not serialize access'), { code: '40001' })
      })
      try {
        const request =
          kind === 'card'
            ? ownerRequest.put(`/api/v1/my/experience-profile-records/${postId}`)
            : ownerRequest
                .put('/api/v1/my/financial-profile')
                .query({ experience_post_id: postId })
                .send({ credit_score_range: '740-799' })
        await request.expect(409)
      } finally {
        restore()
      }
    },
  )

  it('prefills and saves the selected member profile, and keeps the subject private', async () => {
    const { owner, member, ownerRequest, memberRequest, experience, grantFinancialAccess } =
      await setupHousehold()
    await grantFinancialAccess()
    const subject = { individual_id: member.individual_id, name: member.username }
    const subjectQuery = { subject_individual_id: member.individual_id }
    await memberRequest
      .put('/api/v1/my/financial-profile')
      .send({ credit_score_range: '670-739' })
      .expect(200)
    const options = await ownerRequest.get('/api/v1/my/experience-subjects').expect(200)
    expect(options.body).toEqual({
      results: [{ ...subject, awaiting_financial_access: false }],
      page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
    })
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
    expect(authorView.body.experience_subject).toEqual({
      ...subject,
      is_self: false,
      awaiting_financial_access: false,
    })
    expect(adminView.body.experience_subject).toEqual({
      ...subject,
      is_self: false,
      awaiting_financial_access: false,
    })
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
      const fixture = await setupHousehold()
      const { owner, member, ownerRequest, memberRequest, householdId, membership, experience } =
        fixture
      await fixture.grantFinancialAccess()
      const individualId = member.individual_id!
      const subjectQuery = { subject_individual_id: individualId }
      const created = await ownerRequest
        .post('/api/v1/posts')
        .send({ post_type: 'experience', ...experience, ...subjectQuery })
        .expect(201)
      if (otherHousehold) {
        const { id } = await insertTestHousehold(owner.id)
        await insertTestHouseholdMembership({ householdId: id, individualId })
        await memberRequest.put(`/api/v1/households/${id}/financial-access`).expect(204)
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
