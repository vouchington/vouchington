import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestModerationReport,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'

describe('community rejection reason disclosure', () => {
  it('tells only a community moderator rejecting a waiting post that its author sees the reason', async () => {
    const [owner, author, member, staff] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    const community = await insertTestCommunity({ createdById: owner.id })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
    await insertTestCommunityMember({ communityId: community.id, userId: member.id })
    const waitingPost = async (clearanceStatus: 'approved' | 'rejected' = 'approved') => {
      const postId = await insertTestPost({
        createdById: author.id,
        slug: `reason-${crypto.randomUUID()}`,
        title: 'A community post',
        markdown: 'Body',
        communityId: community.id,
        clearanceStatus,
      })
      await insertTestPendingCommunityPostReview({
        communityId: community.id,
        postId,
        submittedById: author.id,
      })
      await insertTestModerationReport({
        reporterUserId: member.id,
        entityType: 'post',
        entityId: postId,
      })
      return postId
    }
    const ordinary = await waitingPost()
    const rejected = await waitingPost('rejected')
    const held = await waitingPost()
    await setTestCommunityPostReviewAutomodFlag({ postId: held, action: 'hold' })

    const read = async (viewer: PrivateUser, path: string) => {
      const request = createRequest()
      await request.authenticateAs(viewer)
      const { body } = await request
        .get(`/api/v1/communities/${community.slug}/${path}`)
        .expect(200)
      const rows = (body.entries ?? body.reports) as {
        entity_id: string
        author_sees_rejection_reason: boolean
      }[]
      expect(rows).toHaveLength(3)
      for (const row of rows) {
        expect(row).not.toHaveProperty('clearance_status')
        expect(row).not.toHaveProperty('rejection_reason_visible')
      }
      return Object.fromEntries(rows.map(row => [row.entity_id, row.author_sees_rejection_reason]))
    }
    for (const path of ['moderation-queue?source=community_review', 'reports/pending']) {
      expect(await read(owner, path)).toEqual({
        [ordinary]: true,
        [held]: false,
        [rejected]: false,
      })
      expect(await read(staff, path)).toEqual({
        [ordinary]: false,
        [held]: false,
        [rejected]: false,
      })
    }
    expect(await read(member, 'moderation-queue')).toEqual({
      [ordinary]: false,
      [held]: false,
      [rejected]: false,
    })
  })
})
