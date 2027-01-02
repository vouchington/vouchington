import { seedApplicationQuestions } from '@voucha/test-helpers/seed-application-questions'
import { it, expect, beforeAll, describe } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { interceptPostgresTransactionQueriesForTest } from '@voucha/test-helpers/injected-transaction-queries'
import { getPendingApplicationForUser } from './pending.mts'
import { createApplication } from './create.mts'
import { getCommunityApplication, searchApplications } from './get.mts'
import { getApplicationQuestions } from './questions.mts'
import { archiveCommunities } from '../archive.mts'
import type { PrivateUser } from '@services/users/types'
import type { Community } from '../types.mts'

describe('index', () => {
  const applicationKeys = [
    '__entity_type',
    'answers',
    'approved_at',
    'community_id',
    'created_at',
    'id',
    'message',
    'rejected_at',
    'rejection_reason',
    'reviewed_at',
    'reviewed_by_id',
    'user_id',
  ]
  let owner: PrivateUser
  let privateCommunity: Community
  let publicCommunity: Community

  beforeAll(async () => {
    owner = await createTestUser()
    ;[privateCommunity, publicCommunity] = await Promise.all([
      insertTestCommunity({ createdById: owner.id, visibility: 'private' }),
      insertTestCommunity({ createdById: owner.id, visibility: 'public' }),
    ])
    await Promise.all([
      insertTestCommunityMember({
        communityId: privateCommunity.id,
        userId: owner.id,
        role: 'owner',
      }),
      insertTestCommunityMember({
        communityId: publicCommunity.id,
        userId: owner.id,
        role: 'owner',
      }),
    ])
  })

  it('rejects answers to a form replaced before filing', async () => {
    const formOwner = await createTestUser()
    const applicant = await createTestUser()
    const community = await insertTestCommunity({
      createdById: formOwner.id,
      visibility: 'private',
    })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: formOwner.id,
      role: 'owner',
    })
    const [original] = await seedApplicationQuestions(formOwner.id, community.id, [
      { question: 'Original', field_type: 'short_text' },
    ])
    const restore = interceptPostgresTransactionQueriesForTest(
      (statement, values) =>
        statement.startsWith('/* createApplication */') && values[0] === community.id,
      async () => {
        await seedApplicationQuestions(formOwner.id, community.id, [
          { question: 'Replacement', field_type: 'short_text' },
        ])
      },
    )

    try {
      await expect(
        createApplication(applicant.id, WEB_PROVENANCE, community.id, {
          [original!.id]: 'Answer to the original form',
        }),
      ).rejects.toMatchObject({ status: 422 })
      expect(await getPendingApplicationForUser(community.id, applicant.id)).toBeNull()
    } finally {
      restore()
    }
  })

  describe('setApplicationQuestions / getApplicationQuestions', () => {
    it('sets and retrieves questions', async () => {
      await seedApplicationQuestions(owner.id, privateCommunity.id, [
        { question: 'Why do you want to join?', field_type: 'long_text', is_required: true },
        { question: 'Agree to rules?', field_type: 'checkbox', is_required: true },
      ])

      const questions = await getApplicationQuestions(privateCommunity.id)
      expect(questions).toHaveLength(2)
      expect(questions[0]!.question).toBe('Why do you want to join?')
      expect(questions[1]!.field_type).toBe('checkbox')
    })

    it('replaces existing questions on re-set', async () => {
      await seedApplicationQuestions(owner.id, privateCommunity.id, [
        { question: 'New question only', field_type: 'short_text', is_required: false },
      ])
      const questions = await getApplicationQuestions(privateCommunity.id)
      expect(questions).toHaveLength(1)
      expect(questions[0]!.question).toBe('New question only')
    })

    it('rejects archived communities', async () => {
      const archivedCommunity = await insertTestCommunity({
        createdById: owner.id,
        visibility: 'private',
      })
      await insertTestCommunityMember({
        communityId: archivedCommunity.id,
        userId: owner.id,
        role: 'owner',
      })
      await archiveCommunities([archivedCommunity.id], null)

      await expect(
        seedApplicationQuestions(owner.id, archivedCommunity.id, [
          { question: 'Why do you want to join?', field_type: 'long_text', is_required: true },
        ]),
      ).rejects.toMatchObject({ status: 403 })
    })
  })

  describe('createApplication', () => {
    it('applicant can submit for a private community', async () => {
      const applicant = await createTestUser()
      const community = await insertTestCommunity({
        createdById: owner.id,
        visibility: 'private',
      })

      const app = await createApplication(applicant.id, WEB_PROVENANCE, community.id, {})
      expect(app.user_id).toBe(applicant.id)
      expect(app.community_id).toBe(community.id)
      expect(app.approved_at).toBeNull()
      expect(app.rejected_at).toBeNull()
      expect(Object.keys(app).toSorted()).toEqual(applicationKeys)
    })

    it('rejects application for a public community', async () => {
      const user = await createTestUser()
      await expect(
        createApplication(user.id, WEB_PROVENANCE, publicCommunity.id, {}),
      ).rejects.toMatchObject({
        status: 422,
      })
    })

    it('rejects duplicate pending application', async () => {
      const applicant = await createTestUser()
      const community = await insertTestCommunity({
        createdById: owner.id,
        visibility: 'private',
      })
      await createApplication(applicant.id, WEB_PROVENANCE, community.id, {})
      await expect(
        createApplication(applicant.id, WEB_PROVENANCE, community.id, {}),
      ).rejects.toMatchObject({
        status: 409,
      })
    })

    it('rejects application for existing member', async () => {
      const user = await createTestUser()
      await insertTestCommunityMember({ communityId: privateCommunity.id, userId: user.id })
      await expect(
        createApplication(user.id, WEB_PROVENANCE, privateCommunity.id, {}),
      ).rejects.toMatchObject({
        status: 409,
      })
    })
  })

  describe('searchApplications', () => {
    it('returns applications for a community', async () => {
      const community = await insertTestCommunity({
        createdById: owner.id,
        visibility: 'private',
      })
      const applicant = await createTestUser()
      const application = await createApplication(applicant.id, WEB_PROVENANCE, community.id, {})

      const result = await searchApplications(community.id)
      expect(result.results.length).toBeGreaterThan(0)
      expect(Object.keys(result.results[0]!).toSorted()).toEqual([
        '__entity_type',
        'answer_count',
        'created_at',
        'id',
        'message_preview',
        'status',
        'user_id',
      ])
      expect(result.results).toHaveLength(1)
      expect(result.results[0]).toMatchObject({
        __entity_type: 'community_application_summary',
        id: application.id,
        user_id: applicant.id,
        status: 'pending',
        message_preview: null,
        answer_count: 0,
      })
    })

    it('truncates the message to a preview', async () => {
      const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
      const applicant = await createTestUser()
      const message = 'x'.repeat(1000)
      await createApplication(applicant.id, WEB_PROVENANCE, community.id, {}, message)

      const { results } = await searchApplications(community.id)
      const preview = results[0]?.message_preview
      expect(preview?.length).toBeLessThan(message.length)
      expect(message.startsWith(preview!)).toBe(true)
    })
  })

  describe('getCommunityApplication', () => {
    it('returns the full application of its own community and 404s for another', async () => {
      const [community, other] = await Promise.all([
        insertTestCommunity({ createdById: owner.id, visibility: 'private' }),
        insertTestCommunity({ createdById: owner.id, visibility: 'private' }),
      ])
      const applicant = await createTestUser()
      const application = await createApplication(
        applicant.id,
        WEB_PROVENANCE,
        community.id,
        {},
        'Hello',
      )

      expect(await getCommunityApplication(community.id, application.id)).toEqual(application)
      await expect(getCommunityApplication(other.id, application.id)).rejects.toMatchObject({
        status: 404,
      })
    })
  })
})
