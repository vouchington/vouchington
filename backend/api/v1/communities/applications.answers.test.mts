import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { RuntimeRequestValidatorRegistry } from '@services/runtime-request-validation'
import contracts from '../../../../api-contracts/v1/request-contracts.json' with { type: 'json' }
import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
} from '@voucha/test-helpers'

const applicationResponses = new RuntimeRequestValidatorRegistry({
  version: 1,
  source: 'checked-in-request-contracts',
  components: contracts.components,
  operations: {
    'GET:/api/v1/communities/:idOrSlug/applications': {
      body: contracts.responses['GET:/api/v1/communities/:idOrSlug/applications'],
    },
    'GET:/api/v1/communities/:idOrSlug/applications/:id': {
      body: contracts.responses['GET:/api/v1/communities/:idOrSlug/applications/:id'],
    },
  },
})

describe('community application answer routes', () => {
  it('keeps unauthenticated malformed answers at 401 and rejects unknown questions with 422', async () => {
    const [owner, applicant] = await Promise.all([createTestUser(), createTestUser()])
    const random = createRandomString(8)
    const community = await insertTestCommunity({
      createdById: owner!.id,
      slug: `apps-answers-${random}`,
      visibility: 'private',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: owner!.id,
      role: 'owner',
    })

    const anonymous = createRequest()
    await anonymous
      .post(`/api/v1/communities/${community.slug}/applications`)
      .set('Content-Type', 'application/json')
      .send({ community_id: community.id, answers: { 'not-a-question': ['nope'] } })
      .expect(401)

    const ownerRequest = createRequest()
    await ownerRequest.authenticateAs(owner!)
    const form = await ownerRequest
      .get(`/api/v1/communities/${community.slug}/application-questions`)
      .expect(200)
    const questions = await ownerRequest
      .put(`/api/v1/communities/${community.slug}/application-questions`)
      .set('Content-Type', 'application/json')
      .send({
        expected_revision: form.body.revision,
        questions: [
          {
            question: 'Choose any ',
            field_type: 'multi_select',
            options: ['Alpha ', 'Beta'],
            is_required: false,
          },
        ],
      })
      .expect(200)
    expect(questions.body.questions[0].options).toEqual(['Alpha', 'Beta'])
    const questionId = questions.body.questions[0].id as string

    const applicantRequest = createRequest()
    await applicantRequest.authenticateAs(applicant!)
    await applicantRequest
      .post(`/api/v1/communities/${community.slug}/applications`)
      .set('Content-Type', 'application/json')
      .send({ community_id: community.id, answers: { 'not-a-question': 'x' } })
      .expect(422)
    await applicantRequest
      .post(`/api/v1/communities/${community.slug}/applications`)
      .set('Content-Type', 'application/json')
      .send({ community_id: community.id, answers: { [questionId]: [1] } })
      .expect(422)

    const created = await applicantRequest
      .post(`/api/v1/communities/${community.slug}/applications`)
      .set('Content-Type', 'application/json')
      .send({ community_id: community.id, answers: { [questionId]: ['Beta', 'Alpha'] } })
      .expect(201)
    expect(created.body.community_application.answers).toEqual({
      [questionId]: ['Beta', 'Alpha'],
    })

    const listed = await ownerRequest
      .get(`/api/v1/communities/${community.slug}/applications`)
      .expect(200)
    expect(listed.body.results).toEqual([
      {
        __entity_type: 'community_application_summary',
        id: created.body.community_application.id,
      },
    ])
    expect(listed.body.page_info.has_next_page).toBe(false)
    expect(listed.body.users[applicant!.id].username).toBe(applicant!.username)
    expect(
      applicationResponses.validateBody(
        'GET:/api/v1/communities/:idOrSlug/applications',
        listed.body,
      ),
    ).toBeNull()
    const { users: _users, ...withoutProfiles } = listed.body
    expect(
      applicationResponses.validateBody(
        'GET:/api/v1/communities/:idOrSlug/applications',
        withoutProfiles,
      ),
    ).not.toBeNull()
    expect(
      listed.body.community_application_summaries[created.body.community_application.id],
    ).toMatchObject({ status: 'pending', answer_count: 1 })
    expect(listed.body).not.toHaveProperty('community_applications')

    const detail = await ownerRequest
      .get(
        `/api/v1/communities/${community.slug}/applications/${created.body.community_application.id}`,
      )
      .expect(200)
    expect(detail.body.community_application.answers).toEqual({ [questionId]: ['Beta', 'Alpha'] })
    expect(
      applicationResponses.validateBody(
        'GET:/api/v1/communities/:idOrSlug/applications/:id',
        detail.body,
      ),
    ).toBeNull()

    await ownerRequest
      .patch(
        `/api/v1/communities/${community.slug}/applications/${created.body.community_application.id}`,
      )
      .set('Content-Type', 'application/json')
      .send({ status: 'approved' })
      .expect(204)
  })
})
