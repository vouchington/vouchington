import { beforeAll, describe, expect, it } from 'vitest'
import {
  createTestMembership,
  createTestUser,
  deleteTestPost,
  getTestPostDeletedAt,
  insertTestCommunityMember,
  recordTestPostModerationDisposition,
  removeTestCommunityMember,
  setPostLLMModerationContentSha256,
  setTestPostClearanceStatus,
  setTestPostRejectedAt,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { deliverModerationAppealForTest } from '@voucha/test-helpers/services/moderation-appeals/resolution.fixtures'
import {
  createUnpublishedPostCommunity,
  insertUnpublishedPost,
} from '@voucha/test-helpers/author-unpublished-community-post'
import { overridePublication } from '@services/communities/publications/moderate'
import { unpublishPost } from '@services/communities/publications/unpublish'
import {
  createModerationAppeal,
  parseCreateModerationAppealInput,
  resolveModerationAppealAccept,
} from '@services/moderation-appeals'
import { listNotifications } from '@services/notifications/list'
import type { PrivateUser } from '@services/users/types'
import { rejectTestCommunityPost } from '@voucha/test-helpers/entities/reject-community-post'

type Fixture = Awaited<ReturnType<typeof createUnpublishedPostCommunity>>

async function signedIn(user: PrivateUser | null) {
  const request = createRequest()
  if (user) await request.authenticateAs(user)
  return request
}

async function rejectWaitingPost(fixture: Fixture, author: PrivateUser, reason: string) {
  const post = await insertUnpublishedPost(fixture, author, 'waiting')
  await rejectTestCommunityPost(fixture.owner, fixture.community.id, post.postId, reason)
  return post
}

describe('community post rejection reason boundaries', () => {
  let fixture: Fixture & {
    moderator: PrivateUser
    siteModerator: PrivateUser
    admin: PrivateUser
  }

  beforeAll(async () => {
    const [base, moderator, siteModerator, admin] = await Promise.all([
      createUnpublishedPostCommunity(),
      createTestUser(),
      createTestUser({ extraRoles: ['moderator'] }),
      createTestUser({ administrator: true }),
    ])
    await insertTestCommunityMember({
      communityId: base.community.id,
      userId: moderator.id,
      role: 'moderator',
    })
    fixture = { ...base, moderator, siteModerator, admin }
  })

  it('keeps the author read-only, out of lists, and without notifications containing the reason', async () => {
    const reason = 'Secret-ish moderator reason for author only.'
    const { postId } = await rejectWaitingPost(fixture, fixture.author, reason)
    await createTestMembership({ user_id: fixture.author.id, plan: 'plus' })
    const author = await signedIn(fixture.author)

    await author.get(`/api/v1/posts/${postId}`).expect(200)
    await author.patch(`/api/v1/posts/${postId}`).send({ title: 'Edited' }).expect(404)
    await author.delete(`/api/v1/posts/${postId}`).expect(404)
    await author.put(`/api/v1/posts/${postId}/vote`).send({ choice: 'like' }).expect(404)
    await author
      .post('/api/v1/posts')
      .send({
        post_type: 'comment',
        parent_post_id: postId,
        markdown: 'Reply to rejected post',
        cf_turnstile_response: 'test-bypass',
      })
      .expect(403)
    await author.put(`/api/v1/bookmarks/post/${postId}/save`).expect(404)
    await author.put(`/api/v1/bookmarks/post/${postId}/subscribe`).expect(404)
    await author.post(`/api/v1/posts/${postId}/lock`).expect(404)
    await author.get(`/api/v1/posts/${postId}/images`).expect(404)
    await author.get(`/api/v1/posts/${postId}/descendants`).expect(404)
    await author.get(`/api/v1/posts/${postId}/follow-context`).expect(404)
    expect(await getTestPostDeletedAt(postId)).toBeNull()

    for (const path of [
      `/api/v1/communities/${fixture.community.id}/posts`,
      `/api/v1/posts?creator=${fixture.author.id}&sort=new`,
    ]) {
      const list = await author.get(path).expect(200)
      expect(JSON.stringify(list.body)).not.toContain(postId)
      expect(JSON.stringify(list.body)).not.toContain(reason)
    }

    expect((await listNotifications(fixture.author.id)).results).toEqual([])
    const memberNotifications = await (
      await signedIn(fixture.member)
    )
      .get('/api/v1/my/notifications')
      .expect(200)
    expect(JSON.stringify(memberNotifications.body)).not.toContain(reason)
    const authorNotifications = await author.get('/api/v1/my/notifications').expect(200)
    expect(JSON.stringify(authorNotifications.body)).not.toContain(reason)
  })

  it('never exposes staff rejection codes or private notes', async () => {
    const privateNote = 'Internal staff escalation note.'
    const { postId } = await insertUnpublishedPost(fixture, fixture.author, 'waiting')
    await rejectTestCommunityPost(fixture.siteModerator, fixture.community.id, postId, privateNote)

    for (const viewer of [null, fixture.author, fixture.owner, fixture.moderator, fixture.member]) {
      const response = await (await signedIn(viewer)).get(`/api/v1/posts/${postId}`).expect(404)
      expect(JSON.stringify(response.body)).not.toContain('staff_rejected')
      expect(JSON.stringify(response.body)).not.toContain(privateNote)
    }

    const staffRes = await (
      await signedIn(fixture.admin)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)
    expect(staffRes.body.community_rejection_reason).toBeUndefined()
    expect(JSON.stringify(staffRes.body)).not.toContain('staff_rejected')
    expect(JSON.stringify(staffRes.body)).not.toContain(privateNote)
  })

  it('does not leak the reason after platform clearance rejection, platform rejection, or sexual_minors', async () => {
    const reason = 'Community reason hidden by platform decision.'

    const clearance = await rejectWaitingPost(fixture, fixture.author, reason)
    await setTestPostClearanceStatus(clearance.postId, 'rejected')
    for (const viewer of [fixture.author, fixture.moderator]) {
      const res = await (
        await signedIn(viewer)
      )
        .get(`/api/v1/posts/${clearance.postId}`)
        .expect(404)
      expect(JSON.stringify(res.body)).not.toContain(reason)
    }

    const platformRejected = await rejectWaitingPost(fixture, fixture.author, reason)
    await setTestPostRejectedAt(platformRejected.postId, new Date())
    for (const viewer of [fixture.author, fixture.moderator]) {
      const res = await (
        await signedIn(viewer)
      )
        .get(`/api/v1/posts/${platformRejected.postId}`)
        .expect(404)
      expect(JSON.stringify(res.body)).not.toContain(reason)
    }

    const blocked = await rejectWaitingPost(fixture, fixture.author, reason)
    await setPostLLMModerationContentSha256(blocked.postId, Buffer.alloc(32, 9))
    await recordTestPostModerationDisposition({
      postId: blocked.postId,
      source: 'openai_omni',
      disposition: 'reject',
      reasonCode: 'sexual_minors',
    })
    for (const viewer of [fixture.author, fixture.moderator]) {
      const res = await (await signedIn(viewer)).get(`/api/v1/posts/${blocked.postId}`).expect(404)
      expect(JSON.stringify(res.body)).not.toContain(reason)
    }
  })

  it('closes a deleted rejected post and a post from a private community the author left', async () => {
    const reason = 'Hidden after delete or removal.'
    const deletedPost = await rejectWaitingPost(fixture, fixture.author, reason)
    await deleteTestPost(deletedPost.postId)
    for (const viewer of [fixture.author, fixture.moderator, fixture.admin]) {
      await (await signedIn(viewer)).get(`/api/v1/posts/${deletedPost.postId}`).expect(404)
    }

    const privateFixture = await createUnpublishedPostCommunity({ visibility: 'private' })
    const privatePost = await rejectWaitingPost(privateFixture, privateFixture.author, reason)
    await (
      await signedIn(privateFixture.author)
    )
      .get(`/api/v1/posts/${privatePost.postId}`)
      .expect(200)
    await removeTestCommunityMember(privateFixture.community.id, privateFixture.author.id)
    await (
      await signedIn(privateFixture.author)
    )
      .get(`/api/v1/posts/${privatePost.postId}`)
      .expect(404)
  })

  it('clears the reason once platform staff restores the post', async () => {
    const reason = 'Old rejected reason.'
    const { postId } = await rejectWaitingPost(fixture, fixture.author, reason)
    await overridePublication(fixture.siteModerator, fixture.community.id, postId, {
      action: 'restore',
      reasonCode: 'appeal_upheld',
    })

    for (const viewer of [null, fixture.member, fixture.author]) {
      const response = await (await signedIn(viewer)).get(`/api/v1/posts/${postId}`).expect(200)
      expect(response.body.community_review_state).toBeUndefined()
      expect(response.body.community_rejection_reason).toBeUndefined()
      expect(JSON.stringify(response.body)).not.toContain(reason)
    }
  })

  it('clears a rejected held post reason when an accepted appeal reinstates it, without losing modlog history', async () => {
    const oldReason = 'Original held-post removal reason.'
    const { postId } = await insertUnpublishedPost(fixture, fixture.author, 'held')
    await rejectTestCommunityPost(fixture.owner, fixture.community.id, postId, oldReason)

    const { appeal } = await createModerationAppeal(
      fixture.author,
      WEB_PROVENANCE,
      parseCreateModerationAppealInput({
        target_type: 'removal',
        target_id: postId,
        appeal_reason: 'The post follows the rules.',
      }),
    )
    await deliverModerationAppealForTest(fixture.siteModerator.id, appeal.id)
    await resolveModerationAppealAccept(fixture.siteModerator, appeal.id, 'staff_or_user')

    await unpublishPost(fixture.owner, fixture.community.id, postId)

    const modRes = await (
      await signedIn(fixture.moderator)
    )
      .get(`/api/v1/posts/${postId}`)
      .expect(200)
    expect(modRes.body.community_review_state).toBe('community_removed')
    expect(modRes.body.community_rejection_reason).toBeUndefined()
    expect(JSON.stringify(modRes.body)).not.toContain(oldReason)

    const modlogRes = await (
      await signedIn(fixture.owner)
    )
      .get(`/api/v1/communities/${fixture.community.slug}/modlog`)
      .expect(200)
    const actions = Object.values(modlogRes.body.moderator_actions) as Array<{
      post_id?: string | null
      action_type?: string
      reason?: string | null
    }>
    expect(actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          post_id: postId,
          action_type: 'remove',
          reason: oldReason,
        }),
      ]),
    )
  })
})
