import { getApplicationForm } from '@services/communities'
import { seedApplicationQuestions } from '@voucha/test-helpers/seed-application-questions'
import { describe, it, expect, onTestFinished } from 'vitest'
import { communityApplicationLimitsConfig } from '@services/communities/applications/question-limits'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  createRandomString,
  archiveTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityApplication,
  removeTestCommunityMember,
} from '@voucha/test-helpers'

describe('Community Application Questions Routes', () => {
  describe('GET /api/v1/communities/:slug/application-questions', () => {
    it('limits a private application preview to recipient ID, name and description', async () => {
      const owner = await createTestUser()
      const caller = await createTestUser()
      const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
      const path = `/api/v1/communities/${community.slug}`
      const request = createRequest()
      await request.get(path).expect(404)
      await request.authenticateAs(caller)
      const detail = await request.get(path).expect(200)
      expect(detail.body).toEqual({
        application: { id: community.id, name: community.name, markdown: community.markdown },
      })
      await request.get(`${path}/posts`).expect(404)
      await request.get(`${path}/members`).expect(404)
    })

    it.each(['public', 'private'] as const)(
      'enforces %s visibility and caching for anonymous, applicants, members and moderators',
      async visibility => {
        for (const role of [
          'anonymous',
          'applicant',
          'removed-applicant',
          'member',
          'moderator',
          'administrator',
        ] as const) {
          const owner = await createTestUser()
          const caller =
            role === 'anonymous'
              ? null
              : await createTestUser(role === 'administrator' ? { administrator: true } : {})
          const community = await insertTestCommunity({
            createdById: owner.id,
            visibility,
            slug: `questions-${createRandomString(12)}`,
          })
          await insertTestCommunityMember({
            communityId: community.id,
            userId: owner.id,
            role: 'owner',
          })
          if (caller && (role === 'member' || role === 'moderator')) {
            await insertTestCommunityMember({ communityId: community.id, userId: caller.id, role })
          }
          if (caller && role === 'removed-applicant') {
            await insertTestCommunityMember({
              communityId: community.id,
              userId: caller.id,
              role: 'member',
            })
            await removeTestCommunityMember(community.id, caller.id)
          }
          const questions = await seedApplicationQuestions(owner.id, community.id, [
            { question: 'Applicant content', field_type: 'long_text', is_required: false },
          ])
          const request = createRequest()
          if (caller) await request.authenticateAs(caller)
          const allowed = visibility === 'public' || role !== 'anonymous'
          const response = await request
            .get(`/api/v1/communities/${community.slug}/application-questions`)
            .expect(allowed ? 200 : 404)
          expect(response.body.questions?.[0]?.id).toBe(allowed ? questions[0]!.id : undefined)
          if (visibility === 'private' && (role === 'applicant' || role === 'removed-applicant')) {
            await request
              .post(`/api/v1/communities/${community.slug}/applications`)
              .send({ community_id: community.id, answers: {} })
              .expect(201)
          }
          expect(response.headers['cache-control']).toBe(
            allowed
              ? visibility === 'public' && role === 'anonymous'
                ? 'public'
                : 'private, no-store'
              : undefined,
          )
        }
      },
    )

    it.each(['eligible', 'archived', 'banned', 'removed'] as const)(
      'checks question access for a pending applicant after %s eligibility state',
      async state => {
        const owner = await createTestUser()
        const caller = await createTestUser()
        const community = await insertTestCommunity({
          createdById: owner.id,
          visibility: 'private',
          slug: `questions-pending-${createRandomString(12)}`,
        })
        await insertTestCommunityMember({
          communityId: community.id,
          userId: owner.id,
          role: 'owner',
        })
        const questions = await seedApplicationQuestions(owner.id, community.id, [
          { question: 'Application content', field_type: 'long_text', is_required: false },
        ])
        await insertTestCommunityApplication({ communityId: community.id, userId: caller.id })
        if (state === 'archived') {
          await archiveTestCommunity({ communityId: community.id, archivedById: owner.id })
        } else if (state === 'banned') {
          await insertTestCommunityBan({
            communityId: community.id,
            userId: caller.id,
            bannedById: owner.id,
          })
        } else if (state === 'removed') {
          await insertTestCommunityMember({
            communityId: community.id,
            userId: caller.id,
            role: 'member',
          })
          await removeTestCommunityMember(community.id, caller.id)
        }
        const request = createRequest()
        await request.authenticateAs(caller)
        if (state === 'banned') {
          await request
            .get(`/api/v1/communities/${community.slug}/application-questions`)
            .expect(404)
          await request.get(`/api/v1/communities/${community.slug}`).expect(404)
          return
        }
        const response = await request
          .get(`/api/v1/communities/${community.slug}/application-questions`)
          .expect(200)
        expect(response.body.questions[0].id).toBe(questions[0]!.id)
        expect(response.headers['cache-control']).toBe('private, no-store')
      },
    )

    it.each(['archived', 'banned'] as const)(
      'conceals questions from an ineligible %s prospective applicant',
      async reason => {
        const owner = await createTestUser()
        const caller = await createTestUser()
        const community = await insertTestCommunity({
          createdById: owner.id,
          visibility: 'private',
          slug: `questions-denied-${createRandomString(12)}`,
        })
        await insertTestCommunityMember({
          communityId: community.id,
          userId: owner.id,
          role: 'owner',
        })
        await seedApplicationQuestions(owner.id, community.id, [
          { question: 'Private content', field_type: 'long_text', is_required: false },
        ])
        if (reason === 'archived') {
          await archiveTestCommunity({ communityId: community.id, archivedById: owner.id })
        } else {
          await insertTestCommunityBan({
            communityId: community.id,
            userId: caller.id,
            bannedById: owner.id,
          })
        }
        const request = createRequest()
        await request.authenticateAs(caller)
        const response = await request
          .get(`/api/v1/communities/${community.id}/application-questions`)
          .expect(404)
        await request.get(`/api/v1/communities/${community.id}`).expect(404)
        expect(response.body).not.toHaveProperty('questions')
        expect(response.headers['cache-control']).toBeUndefined()
      },
    )
  })

  describe('PUT /api/v1/communities/:slug/application-questions', () => {
    it('returns 403 as non-owner', async () => {
      const [owner, regular] = await Promise.all([createTestUser(), createTestUser()])
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: owner!.id,
        slug: `app-questions-put-403-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: regular!.id,
        role: 'member',
      })

      const request = createRequest()
      await request.authenticateAs(regular!)

      await request
        .put(`/api/v1/communities/${community.slug}/application-questions`)
        .set('Content-Type', 'application/json')
        .send({
          expected_revision: (await getApplicationForm(community.id)).revision,
          questions: [],
        })
        .expect(403)
    })

    it('sets questions and returns 200 as owner', async () => {
      const user = await createTestUser()
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: user.id,
        slug: `app-questions-put-ok-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: user.id,
        role: 'owner',
      })

      const request = createRequest()
      await request.authenticateAs(user)

      const questions = [
        {
          question: 'Why do you want to join?',
          field_type: 'long_text',
          is_required: true,
        },
      ]

      const response = await request
        .put(`/api/v1/communities/${community.slug}/application-questions`)
        .set('Content-Type', 'application/json')
        .send({ expected_revision: (await getApplicationForm(community.id)).revision, questions })
        .expect(200)

      expect(Array.isArray(response.body.questions)).toBe(true)
      expect(response.body.questions.length).toBe(1)
      expect(response.body.questions[0].question).toBe('Why do you want to join?')
    })

    it.each([
      {
        field: 'questions_per_community',
        code: 'COMMUNITY_APPLICATION_QUESTION_LIMIT_REACHED',
        body: [
          { question: 'One?', field_type: 'short_text' },
          { question: 'Two?', field_type: 'short_text' },
        ],
      },
      {
        field: 'options_per_question',
        code: 'COMMUNITY_APPLICATION_QUESTION_OPTION_LIMIT_REACHED',
        body: [{ question: 'Pick', field_type: 'single_select', options: ['a', 'b'] }],
      },
    ])('returns $code with 409 one past the $field cap', async ({ field, code, body }) => {
      onTestFinished(
        overrideDynamicConfigFieldsForTest(communityApplicationLimitsConfig, { [field]: 1 }),
      )
      const user = await createTestUser()
      const community = await insertTestCommunity({
        createdById: user.id,
        slug: `app-questions-cap-${createRandomString(8)}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: user.id,
        role: 'owner',
      })
      const request = createRequest()
      await request.authenticateAs(user)

      const before = await getApplicationForm(community.id)
      const response = await request
        .put(`/api/v1/communities/${community.slug}/application-questions`)
        .set('Content-Type', 'application/json')
        .send({ expected_revision: before.revision, questions: body })
        .expect(409)

      expect(response.body.code).toBe(code)
      expect(await getApplicationForm(community.id)).toEqual(before)
    })
  })
})
