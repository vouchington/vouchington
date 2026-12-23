import { describe, it, expect } from 'vitest'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityBan,
  removeTestCommunityMember,
  insertTestCommunityMember,
  insertTestCommunityInvite,
  insertTestCommunityApplication,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  WEB_PROVENANCE,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import { createRandomString } from '@voucha/test-helpers/data'
import { joinCommunity } from '../../members/join.mts'
import { createApplication } from '../../applications/create.mts'
import { getApplication } from '../../applications/get.mts'
import { searchInvites } from '../../invites/get.mts'
import { redeemInviteCode } from '../../invites/redeem.mts'
import { approveApplication } from '../../applications/review.mts'
import { approvePublication } from '../../publications/moderate.mts'
import { loadCommunityForViewer } from '../../get.mts'
import { liftCommunityBan } from '../lift.mts'

// Post-creation/comment ban enforcement lives in
// @services/posts/__tests__/community-ban-enforcement.test.mts instead: those cases call the
// real createPost, which communities must not depend on.
describe('community ban enforcement', () => {
  it('denies private reads until an active ban is lifted even if membership still exists', async () => {
    const [owner, user] = await Promise.all([createTestUser(), createTestUser()])
    const community = await insertTestCommunity({ createdById: owner.id, visibility: 'private' })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    await insertTestCommunityMember({ communityId: community.id, userId: user.id })
    const ban = await insertTestCommunityBan({
      communityId: community.id,
      userId: user.id,
      bannedById: owner.id,
    })

    await expect(loadCommunityForViewer(user, community.id)).rejects.toMatchObject({ status: 404 })
    await expect(
      loadCommunityForViewer(user, community.slug, { readOnly: false }),
    ).rejects.toMatchObject({ status: 404 })

    await liftCommunityBan(owner, community.id, ban.id)
    await expect(loadCommunityForViewer(user, community.id)).resolves.toMatchObject({
      membership: { user_id: user.id },
    })
  })

  describe('join enforcement', () => {
    it('banned user cannot join', async () => {
      const [owner, user] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner!.id,
        visibility: 'public',
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })
      await insertTestCommunityBan({
        communityId: community.id,
        userId: user!.id,
        bannedById: owner!.id,
      })

      await expect(joinCommunity(user!.id, community)).rejects.toMatchObject({
        status: 403,
        code: 'COMMUNITY_BANNED',
      })
    })
  })

  describe('application enforcement', () => {
    it('banned user cannot apply to private community', async () => {
      const [owner, user] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner!.id,
        visibility: 'private',
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })
      await insertTestCommunityBan({
        communityId: community.id,
        userId: user!.id,
        bannedById: owner!.id,
      })

      await expect(
        createApplication(user!.id, WEB_PROVENANCE, community.id, {}),
      ).rejects.toMatchObject({
        status: 403,
        code: 'COMMUNITY_BANNED',
      })
    })
  })

  describe('invite-redemption enforcement', () => {
    it('banned user cannot redeem an invite to rejoin', async () => {
      const [owner, user] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner!.id,
        visibility: 'private',
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })
      const invite = await insertTestCommunityInvite({
        communityId: community.id,
        invitedById: owner!.id,
        invitedUserId: user!.id,
      })
      await insertTestCommunityBan({
        communityId: community.id,
        userId: user!.id,
        bannedById: owner!.id,
      })

      await expect(redeemInviteCode(user!.id, invite.code)).rejects.toMatchObject({
        status: 403,
        code: 'COMMUNITY_BANNED',
      })
      const { results } = await searchInvites(community.id)
      expect(results).toEqual([
        expect.objectContaining({ id: invite.id, accepted_at: null, revoked_at: null }),
      ])
    })
  })

  describe('application-approval enforcement', () => {
    it('moderator cannot approve an application for a banned user', async () => {
      const [owner, user] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner!.id,
        visibility: 'private',
      })
      await insertTestCommunityMember({
        communityId: community.id,
        userId: owner!.id,
        role: 'owner',
      })
      const application = await insertTestCommunityApplication({
        communityId: community.id,
        userId: user!.id,
      })
      await insertTestCommunityBan({
        communityId: community.id,
        userId: user!.id,
        bannedById: owner!.id,
      })

      await expect(approveApplication(owner!, application.id)).rejects.toMatchObject({
        status: 403,
        code: 'COMMUNITY_BANNED',
      })
      expect(await getApplication(application.id)).toMatchObject({
        approved_at: null,
        rejected_at: null,
        reviewed_at: null,
      })
    })
  })

  describe('publication-approval enforcement', () => {
    it('moderator cannot approve a banned user pending post', async () => {
      const [owner, user] = await Promise.all([createTestUser(), createTestUser()])
      const community = await insertTestCommunity({
        createdById: owner!.id,
        slug: `ban-pub-${createRandomString(8)}`,
        visibility: 'public',
        post_approval_required_at: new Date(),
      })
      await Promise.all([
        insertTestCommunityMember({ communityId: community.id, userId: owner!.id, role: 'owner' }),
        insertTestCommunityMember({ communityId: community.id, userId: user!.id }),
      ])
      const postId = await insertTestPost({
        title: `Pending ban post ${createRandomString(8)}`,
        slug: `ban-pending-${createRandomString(8)}`,
        createdById: user!.id,
        markdown: 'content',
        communityId: community.id,
      })
      await insertTestPendingCommunityPostReview({
        communityId: community.id,
        postId,
        submittedById: user!.id,
      })

      await insertTestCommunityBan({
        communityId: community.id,
        userId: user!.id,
        bannedById: owner!.id,
      })
      await removeTestCommunityMember(community.id, user!.id)

      await expect(
        approvePublication(owner!, community.id, postId, {
          reviewVersion: await getTestPostReviewVersion(postId),
        }),
      ).rejects.toMatchObject({
        status: 403,
        code: 'COMMUNITY_BANNED',
      })
    })
  })
})
