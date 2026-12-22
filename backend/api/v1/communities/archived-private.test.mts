import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  archiveTestCommunity,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityApplication,
  insertTestCommunityBan,
  insertTestCommunityMember,
} from '@voucha/test-helpers'

async function archivedPrivateCommunity() {
  const owner = await createTestUser()
  const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
  const communityId = community.id
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  await archiveTestCommunity({ communityId, archivedById: owner.id })
  return { owner, communityId, path: `/api/v1/communities/${community.slug}` }
}

describe('archived private community access', () => {
  it('lets the owner open settings and restore the community', async () => {
    const { owner, path } = await archivedPrivateCommunity()
    const request = createRequest()
    await request.authenticateAs(owner)
    const detail = await request.get(path).expect(200)
    expect(detail.body.membership.role).toBe('owner')
    expect(detail.body.community.archived_at).toBeTruthy()
    await request.patch(path).send({ archive: false }).expect(200)
    const restored = await request.get(path).expect(200)
    expect(restored.body.community.archived_at).toBeNull()
  })

  it.each(['member', 'applicant', 'administrator', 'moderator'] as const)(
    'keeps access for a %s',
    async role => {
      const { communityId, path } = await archivedPrivateCommunity()
      const user = await createTestUser(
        role === 'moderator'
          ? { extraRoles: ['moderator'] }
          : { administrator: role === 'administrator' },
      )
      const userId = user.id
      if (role === 'member')
        await insertTestCommunityMember({ communityId, userId, role: 'member' })
      if (role === 'applicant') await insertTestCommunityApplication({ communityId, userId })
      const request = createRequest()
      await request.authenticateAs(user)
      const detail = await request.get(path).expect(200)
      await request.get(`${path}/application-questions`).expect(200)
      expect(detail.body.community.id).toBe(communityId)
      expect(detail.body.has_pending_application).toBe(role === 'applicant')
    },
  )

  it.each(['signed out', 'stranger', 'banned member'] as const)(
    'conceals detail and questions from a %s',
    async role => {
      const { communityId, owner, path } = await archivedPrivateCommunity()
      const request = createRequest()
      if (role !== 'signed out') {
        const user = await createTestUser()
        if (role === 'banned member') {
          await insertTestCommunityMember({ communityId, userId: user.id, role: 'member' })
          await insertTestCommunityBan({ communityId, userId: user.id, bannedById: owner.id })
        }
        await request.authenticateAs(user)
      }
      await request.get(path).expect(404)
      await request.get(`${path}/application-questions`).expect(404)
    },
  )
})
