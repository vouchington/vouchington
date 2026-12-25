import { listNotifications } from '@services/notifications/list'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  createRandomString,
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestPost,
  getTestPostReviewVersion,
} from '@voucha/test-helpers'
import {
  getTestPublicationReviewChanges,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
} from '@voucha/test-helpers/entities/community-post-reviews'
import type { Community } from '../types.mts'
import type { PrivateUser } from '@services/users/types'
import { getPublicationReview } from './access.mts'
import { overridePublication } from './platform-override.mts'
import { approvePublication } from './moderate.mts'
import { unpublishPost } from './unpublish.mts'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

describe('platform publication overrides', () => {
  let owner: PrivateUser
  let member: PrivateUser
  let siteModerator: PrivateUser
  let community: Community

  async function insertPost(pending: boolean): Promise<string> {
    const value = createRandomString(8)
    const postId = await insertTestPost({
      title: `Platform override ${value}`,
      slug: `platform-override-${value}`,
      markdown: 'Community publication content',
      createdById: member.id,
      communityId: community.id,
    })
    if (pending) {
      await insertTestPendingCommunityPostReview({
        communityId: community.id,
        postId,
        submittedById: member.id,
      })
    } else {
      await insertTestCommunityPostReview({
        communityId: community.id,
        postId,
        submittedById: member.id,
      })
    }
    return postId
  }

  beforeAll(async () => {
    ;[owner, member, siteModerator] = await Promise.all([
      createTestUser(),
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
    ])
    community = await insertTestCommunity({
      createdById: owner.id,
      post_approval_required_at: new Date(),
    })
    await insertTestCommunityMember({ communityId: community.id, userId: owner.id, role: 'owner' })
  })

  it('requires staff to unpublish a published post', async () => {
    const postId = await insertPost(false)
    await expect(
      rejectTestCommunityPost(siteModerator, community.id, postId, 'Policy'),
    ).rejects.toMatchObject({ status: 409 })
    await expect(getPublicationReview(community.id, postId)).resolves.toMatchObject({
      approved_at: expect.any(Date),
      rejected_at: null,
      unpublished_at: null,
    })
  })

  it('preserves an existing removal when staff try to reject the post', async () => {
    const postId = await insertPost(false)
    await unpublishPost(owner, community.id, postId)
    const removed = await getPublicationReview(community.id, postId)
    expect(removed?.unpublished_at).toBeInstanceOf(Date)
    await expect(
      rejectTestCommunityPost(siteModerator, community.id, postId, 'Policy'),
    ).rejects.toMatchObject({
      status: 409,
      message: 'Cannot reject a post that is published or has already been removed',
    })
    await expect(getPublicationReview(community.id, postId)).resolves.toMatchObject({
      rejected_at: null,
      unpublished_at: removed?.unpublished_at,
    })
  })

  it('silently rejects a pending post', async () => {
    const postId = await insertPost(true)
    await rejectTestCommunityPost(siteModerator, community.id, postId, 'Policy')
    await expect(getPublicationReview(community.id, postId)).resolves.toMatchObject({
      rejected_at: expect.any(Date),
      unpublished_at: null,
    })
    const page = await listNotifications(member.id, { readOnly: false })
    expect(Object.values(page.notifications).filter(row => row.post_id === postId)).toEqual([])
  })

  it('lets site moderators override a community decision and prevents a community owner from reversing it', async () => {
    const postId = await insertPost(true)
    await rejectTestCommunityPost(owner, community.id, postId, 'Not relevant')
    await overridePublication(siteModerator, community.id, postId, {
      action: 'restore',
      reasonCode: 'appeal_upheld',
      privateNote: 'Reviewed platform policy context',
    })

    await expect(unpublishPost(owner, community.id, postId)).rejects.toMatchObject({ status: 403 })
    await expect(getPublicationReview(community.id, postId)).resolves.toMatchObject({
      approved_at: expect.any(Date),
      rejected_at: null,
      platform_override_action: 'restore',
      platform_override_reason_code: 'appeal_upheld',
    })
  })

  it('notifies the author once per removal, including after restoration', async () => {
    const postId = await insertPost(false)
    async function notices() {
      const page = await listNotifications(member.id, { readOnly: false })
      return Object.values(page.notifications).filter(row => row.post_id === postId)
    }
    await unpublishPost(owner, community.id, postId)
    expect(await notices()).toMatchObject([
      {
        kind: 'post_removed',
        community_id: community.id,
        target_path: '/my/removed-posts',
        actor_user_id: null,
        sent_by_id: null,
        moderation_report_id: null,
      },
    ])
    await overridePublication(siteModerator, community.id, postId, {
      action: 'restore',
      reasonCode: 'staff_restored',
    })
    await unpublishPost(siteModerator, community.id, postId)
    await unpublishPost(siteModerator, community.id, postId)
    expect(await notices()).toHaveLength(2)
  })

  it('restores an unpublished publication and preserves both events', async () => {
    const postId = await insertPost(false)
    await unpublishPost(owner, community.id, postId)
    await overridePublication(siteModerator, community.id, postId, {
      action: 'restore',
      reasonCode: 'staff_restored',
      privateNote: 'The original removal was overturned',
    })

    await expect(getPublicationReview(community.id, postId)).resolves.toMatchObject({
      approved_at: expect.any(Date),
      unpublished_at: null,
      platform_override_action: 'restore',
      platform_override_by_id: siteModerator.id,
    })
    await expect(getTestPublicationReviewChanges(community.id, postId)).resolves.toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: 'unpublish', is_platform_override: false }),
        expect.objectContaining({
          action: 'restore',
          is_platform_override: true,
          reason_code: 'staff_restored',
          private_note: 'The original removal was overturned',
        }),
      ]),
    )
  })

  it('routes platform staff through overrides from the community moderation entry points', async () => {
    const approvePostId = await insertPost(true)
    const rejectPostId = await insertPost(true)
    const unpublishPostId = await insertPost(false)

    await approvePublication(siteModerator, community.id, approvePostId, {
      reviewVersion: await getTestPostReviewVersion(approvePostId),
    })
    await rejectTestCommunityPost(
      siteModerator,
      community.id,
      rejectPostId,
      'Private staff context',
    )
    await unpublishPost(siteModerator, community.id, unpublishPostId)

    await expect(getPublicationReview(community.id, approvePostId)).resolves.toMatchObject({
      platform_override_action: 'approve',
      platform_override_reason_code: 'staff_approved',
    })
    await expect(getPublicationReview(community.id, rejectPostId)).resolves.toMatchObject({
      platform_override_action: 'reject',
      platform_override_private_note: 'Private staff context',
      platform_override_reason_code: 'staff_rejected',
    })
    await expect(getPublicationReview(community.id, unpublishPostId)).resolves.toMatchObject({
      platform_override_action: 'unpublish',
      platform_override_reason_code: 'staff_unpublished',
    })
  })
})
