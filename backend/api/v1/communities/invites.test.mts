import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityInvite,
  insertTestCommunityApplication,
  insertTestCommunityBan,
  createRandomString,
} from '@voucha/test-helpers'
import { registerCommunityListGetAuthTests } from '../../../test-helpers/community-list-get-auth-tests.mts'

describe('Community Invites Routes', () => {
  describe('GET /api/v1/communities/:slug/invites', () => {
    registerCommunityListGetAuthTests({
      resource: 'invites',
      unauthenticatedSlugPrefix: 'invites-get-401-',
      forbiddenSlugPrefix: 'invites-get-403-',
      okSlugPrefix: 'invites-get-ok-',
    })

    it.each(['visitor', 'applicant', 'banned', 'moderator', 'administrator'] as const)(
      'checks private invite list authority for %s without community membership',
      async role => {
        const owner = await createTestUser()
        const viewer = await createTestUser({
          administrator: role === 'administrator',
          extraRoles: role === 'moderator' ? ['moderator'] : [],
        })
        const community = await insertTestCommunity({
          createdById: owner.id,
          visibility: 'private',
        })
        const target = { communityId: community.id, userId: viewer.id }
        if (role === 'applicant') await insertTestCommunityApplication(target)
        if (role === 'banned') await insertTestCommunityBan({ ...target, bannedById: owner.id })
        const request = createRequest()
        await request.authenticateAs(viewer)
        await request
          .get(`/api/v1/communities/${community.id}/invites`)
          .expect(role === 'administrator' ? 200 : 403)
      },
    )

    it('returns pending invite metadata without either code or hash', async () => {
      const owner = await createTestUser()
      const community = await insertTestCommunity({ createdById: owner.id })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner.id,
        role: 'owner',
      })
      const recipient = await createTestUser({ username: createRandomString(12) })
      await insertTestCommunityInvite({
        communityId: community.id,
        invitedById: owner.id,
        invitedUserId: recipient.id,
      })
      const invite = await insertTestCommunityInvite({
        communityId: community.id,
        invitedById: owner.id,
        invitedEmail: `tests+list-${createRandomString(8)}@voucha.ai`,
      })

      const request = createRequest()
      await request.authenticateAs(owner)
      const response = await request
        .get(`/api/v1/communities/${community.slug}/invites`)
        .expect(200)
      expect(response.body.users).toEqual({
        [recipient.id]: { id: recipient.id, username: recipient.username },
      })
      const listed = response.body.community_invites[invite.id]
      expect(listed).toMatchObject({ id: invite.id, community_id: community.id })
      expect(listed.__entity_type).toBe('community_invite')
      expect(listed).not.toHaveProperty('code')
      expect(listed).not.toHaveProperty('code_hash')
    })
  })

  describe('POST /api/v1/communities/:slug/invites', () => {
    it('returns 403 for a non-member', async () => {
      const [owner, stranger] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner.id,
        slug: `invites-create-403-${createRandomString(8)}`,
      })

      const request = createRequest()
      await request.authenticateAs(stranger)
      await request
        .post(`/api/v1/communities/${community.slug}/invites`)
        .set('Content-Type', 'application/json')
        .send({ email: 'tests+test@voucha.ai' })
        .expect(403)
    })

    it('returns 404 for a missing community', async () => {
      const user = await createTestUser()

      const request = createRequest()
      await request.authenticateAs(user)
      await request
        .post(`/api/v1/communities/invites-create-missing-${createRandomString(8)}/invites`)
        .set('Content-Type', 'application/json')
        .send({ email: 'tests+test@voucha.ai' })
        .expect(404)
    })

    it('creates invite with email and returns 201 as mod', async () => {
      const user = await createTestUser()
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: user.id,
        slug: `invites-create-email-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: user.id,
        role: 'owner',
      })

      const request = createRequest()
      await request.authenticateAs(user)

      const response = await request
        .post(`/api/v1/communities/${community.slug}/invites`)
        .set('Content-Type', 'application/json')
        .send({ email: `tests+invite-${random}@voucha.ai` })
        .expect(201)

      expect(response.body).toHaveProperty('community_invite')
      expect(response.body.community_invite.community_id).toBe(community.id)
      expect(response.body.community_invite.__entity_type).toBe('community_invite')
      expect(response.body.community_invite.code).toMatch(/^[a-f0-9]{8}$/)
      expect(response.body.community_invite).not.toHaveProperty('code_hash')
    })

    it('creates invite with username and returns 201 as mod', async () => {
      const [owner, invitee] = await Promise.all([createTestUser(), createTestUser()])
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: owner!.id,
        slug: `invites-create-username-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })

      const request = createRequest()
      await request.authenticateAs(owner!)

      const response = await request
        .post(`/api/v1/communities/${community.slug}/invites`)
        .set('Content-Type', 'application/json')
        .send({ username: invitee!.username })
        .expect(201)

      expect(response.body).toHaveProperty('community_invite')
      expect(response.body.community_invite.code).toMatch(/^[a-f0-9]{8}$/)
      expect(response.body.community_invite).not.toHaveProperty('code_hash')
      expect(response.body.community_invite.invited_user_id).toBe(invitee!.id)
    })
  })

  describe('DELETE /api/v1/communities/:slug/invites/:id', () => {
    it('revokes invite and returns 204 as mod', async () => {
      const user = await createTestUser()
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: user.id,
        slug: `invites-delete-ok-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: user.id,
        role: 'owner',
      })

      const invite = await insertTestCommunityInvite({
        communityId: community.id,
        invitedById: user.id,
        invitedEmail: `tests+revoke-${random}@voucha.ai`,
      })

      const request = createRequest()
      await request.authenticateAs(user)

      await request.delete(`/api/v1/communities/${community.slug}/invites/${invite.id}`).expect(204)
    })
  })

  describe('POST /api/v1/communities/invite-redemptions', () => {
    it('redeems valid code and returns 200', async () => {
      const [owner, redeemer] = await Promise.all([createTestUser(), createTestUser()])
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: owner!.id,
        slug: `invites-redeem-ok-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })

      const code = createRandomString(8)
      await insertTestCommunityInvite({
        communityId: community.id,
        invitedById: owner!.id,
        invitedUserId: redeemer!.id,
        code,
      })

      const request = createRequest()
      await request.authenticateAs(redeemer!)

      const response = await request
        .post('/api/v1/communities/invite-redemptions')
        .set('Content-Type', 'application/json')
        .send({ code })
        .expect(200)

      expect(response.body).toHaveProperty('community_invite')
      expect(response.body.community_invite).not.toHaveProperty('code')
      expect(response.body.community_invite.__entity_type).toBe('community_invite')
      expect(response.body.community_invite).not.toHaveProperty('code_hash')
    })

    it('lets another account use an emailed code without showing it the invited address', async () => {
      const [owner, redeemer] = await Promise.all([createTestUser(), createTestUser()])
      const random = createRandomString(8)
      const community = await insertTestCommunity({
        createdById: owner!.id,
        slug: `invites-redeem-email-${random}`,
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })
      const invitedEmail = `tests+${random}@voucha.ai`.toLowerCase()
      const { code } = await insertTestCommunityInvite({
        communityId: community.id,
        invitedById: owner!.id,
        invitedEmail,
      })

      const request = createRequest()
      await request.authenticateAs(redeemer!)
      const response = await request
        .post('/api/v1/communities/invite-redemptions')
        .send({ code })
        .expect(200)

      expect(response.body.community_invite).toMatchObject({
        community_id: community.id,
        accepted_by_id: redeemer!.id,
      })
      expect(JSON.stringify(response.body)).not.toContain(invitedEmail)
    })
  })
})
