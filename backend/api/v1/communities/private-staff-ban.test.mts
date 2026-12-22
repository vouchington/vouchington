import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  archiveTestCommunity,
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityBan,
  insertTestCommunityInvite,
  insertTestCommunityMember,
} from '@voucha/test-helpers'
import { createCommunityPostFixture } from '@voucha/test-helpers/services/posts/test-support'

describe('private community bans', () => {
  it.each(['administrator', 'moderator'] as const)(
    'lets a banned %s view but not participate',
    async role => {
      const owner = await createTestUser()
      const staff = await createTestUser(
        role === 'administrator' ? { administrator: true } : { extraRoles: [role] },
      )
      const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
      const communityId = community.id
      await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
      const code = createRandomString(8)
      await insertTestCommunityInvite({
        communityId,
        invitedById: owner.id,
        invitedUserId: staff.id,
        code,
      })
      await insertTestCommunityBan({ communityId, userId: staff.id, bannedById: owner.id })
      const request = createRequest()
      await request.authenticateAs(staff)
      const path = `/api/v1/communities/${community.slug}`
      const detail = await request.get(path).expect(200)
      expect(detail.body.community.id).toBe(communityId)
      await request.get(`${path}/application-questions`).expect(200)
      const application = await request
        .post(`${path}/applications`)
        .send({ community_id: communityId, answers: {} })
        .expect(403)
      expect(application.body.code).toBe('COMMUNITY_BANNED')
      await request.post(`${path}/members`).expect(403)
      const redemption = await request
        .post('/api/v1/communities/invite-redemptions')
        .send({ code })
        .expect(403)
      expect(redemption.body.code).toBe('COMMUNITY_BANNED')
      await expect(
        createCommunityPostFixture(staff, communityId, { privacy: 'private', broadcast: 'users' }),
      ).rejects.toMatchObject({ status: 403 })
      await archiveTestCommunity({ communityId, archivedById: owner.id })
      const archived = await request.get(path).expect(200)
      expect(archived.body.community.archived_at).toBeTruthy()
      await request.get(`${path}/application-questions`).expect(200)
    },
  )
})
