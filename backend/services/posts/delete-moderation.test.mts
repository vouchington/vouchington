import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createTestUser,
  suspendTestUser,
  softDeleteUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  insertTestModerationReport,
  getModeratorActionRowsForTest,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { deliverModerationAppealForTest } from '@voucha/test-helpers/services/moderation-appeals/resolution.fixtures'
import {
  createModerationAppeal,
  parseCreateModerationAppealInput,
  resolveModerationAppealAccept,
} from '@services/moderation-appeals'
import { listNotifications } from '@services/notifications/list'
import { getModerationReportById } from '@services/moderation-reports/get-by-id'
import {
  listUserRemovedPosts,
  unpublishPost,
  getCommunityPostReview,
} from '@services/communities/publications/index'
import { searchCommunityModerationQueue } from '@services/communities/publications/moderation-queue'
import { getVisibleCommentDescendantIdsPage } from '@services/comments/descendant-ids'
import { getPostByAny } from './get.mts'
import { runBeforePostgresStatementForTest } from '@voucha/test-helpers/injected-failures'
import { requestPostProof } from './proof-requests.mts'
import { getPostProofState } from './proof-access.mts'
import { reportFeedbackForPost } from '@voucha/test-helpers/entities/moderation-training-feedbacks'
import { deletePost } from './delete.mts'

const acceptedReport = {
  event_type: 'report_resolved',
  label: 'accepted',
  human_action: 'report_actioned',
}

async function thread(pendingReview = false, visibility: 'public' | 'private' = 'public') {
  const [author, owner, admin, reporter] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser({ administrator: true }),
    createTestUser(),
  ])
  const { id: communityId } = await insertTestCommunity({ createdById: owner.id, visibility })
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  const rootId = await insertTestPost({
    communityId,
    createdById: author.id,
    title: crypto.randomUUID(),
    slug: crypto.randomUUID(),
    markdown: 'Discussion',
    clearanceStatus: 'approved',
  })
  const review = { communityId, postId: rootId, submittedById: author.id }
  if (pendingReview) await insertTestPendingCommunityPostReview(review)
  else await insertTestCommunityPostReview(review)
  const comment = (parentId = rootId, clearanceStatus: 'approved' | 'pending' = 'approved') =>
    insertTestPost({
      communityId,
      createdById: author.id,
      title: '',
      slug: crypto.randomUUID(),
      markdown: 'Reply',
      postType: 'comment',
      rootId,
      parentId,
      clearanceStatus,
    })
  const report = (entityId: string, reporterUserId = reporter.id) =>
    insertTestModerationReport({
      entityId,
      entityType: entityId === rootId ? 'post' : 'comment',
      reporterUserId,
      reason: 'spam',
    })
  const notices = async (id = author.id) =>
    Object.values((await listNotifications(id)).notifications)
  const queue = async () =>
    (await searchCommunityModerationQueue(communityId, { limit: 10 })).entries
  return { author, owner, admin, reporter, communityId, rootId, comment, report, notices, queue }
}

describe('moderator and author deletion', () => {
  it('keeps replies in place and credits the moderator for every report on a removed comment', async () => {
    const { author, owner, reporter, communityId, rootId, comment, report, notices, queue } =
      await thread()
    const id = await comment()
    const reply = await comment(id)
    const first = await report(id)
    const second = await report(id, owner.id)
    expect(await queue()).toHaveLength(2)
    await deletePost(owner, (await getPostByAny(id))!, { communityMemberRole: 'owner' })
    expect(await queue()).toEqual([])
    for (const reportId of [first, second])
      expect(await getModerationReportById(reportId)).toMatchObject({
        status: 'actioned',
        resolved_by_id: owner.id,
        entity_type: 'comment',
      })
    expect(await reportFeedbackForPost(id)).toEqual(
      [first, second].toSorted().map(moderation_report_id => ({
        moderation_report_id,
        ...acceptedReport,
        actor_user_id: owner.id,
        community_id: communityId,
        metadata: { entity_type: 'comment', entity_id: id, report_reason: 'spam' },
      })),
    )
    expect(await notices(reporter.id)).toMatchObject([
      { kind: 'report_reviewed', moderation_report_id: first },
    ])
    expect(await notices()).toMatchObject([
      {
        kind: 'post_removed',
        actor_user_id: null,
        sent_by_id: null,
        moderation_report_id: null,
        community_id: communityId,
        target_path: null,
        target_intent: 'notifications_inbox',
      },
    ])
    expect(await getModeratorActionRowsForTest({ communityId })).toMatchObject([
      { action_type: 'remove', actor_user_id: owner.id, post_id: id },
    ])
    expect((await listUserRemovedPosts(author.id, { includePlatform: true })).results).toEqual([])
    expect(
      (await getVisibleCommentDescendantIdsPage(null, rootId, rootId, { limit: 10 })).results,
    ).toEqual([id, reply])
  })

  it('leaves reports for another moderator when the owner unpublishes their own post', async () => {
    const { owner, communityId, reporter } = await thread()
    const id = await insertTestPost({
      communityId,
      createdById: owner.id,
      title: crypto.randomUUID(),
      slug: crypto.randomUUID(),
      markdown: 'Owner discussion',
    })
    await insertTestCommunityPostReview({ communityId, postId: id, submittedById: owner.id })
    const reportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: id,
    })
    await unpublishPost(owner, communityId, id)
    expect((await getCommunityPostReview(communityId, id))?.unpublished_at).toBeInstanceOf(Date)
    expect(await getModerationReportById(reportId)).toMatchObject({
      status: 'pending',
      resolved_by_id: null,
    })
  })

  it.each(['suspended', 'deleted'])(
    'refuses delegated unpublish if the administrator is %s at write time',
    async state => {
      const { admin, communityId, rootId, report, notices } = await thread()
      const reportId = await report(rootId)
      const post = (await getPostByAny(rootId))!
      onTestFinished(
        runBeforePostgresStatementForTest('/* overridePublication */', () =>
          state === 'suspended' ? suspendTestUser(admin.id) : softDeleteUser(admin.id),
        ),
      )
      await expect(deletePost(admin, post, { delegated: true })).rejects.toMatchObject({
        status: 401,
      })
      expect(await getCommunityPostReview(communityId, rootId)).toMatchObject({
        unpublished_at: null,
      })
      expect(await getModerationReportById(reportId)).toMatchObject({ status: 'pending' })
      expect(await notices()).toEqual([])
    },
  )

  it.each(['owner', 'admin'] as const)(
    'restores the community post after an accepted appeal of a removal by %s',
    async role => {
      const { author, owner, admin, communityId, rootId, report, notices, queue } = await thread()
      const reportId = await report(rootId)
      const proofId = await insertTestModerationReport({
        entityType: 'post',
        entityId: rootId,
        reporterUserId: owner.id,
        reason: 'proof',
      })
      const deadline = new Date(Date.now() + 8 * 86400000)
      await requestPostProof(admin, proofId, deadline)
      const actor = role === 'owner' ? owner : admin
      if (role === 'owner') await unpublishPost(owner, communityId, rootId)
      else await deletePost(admin, (await getPostByAny(rootId))!)
      expect(await reportFeedbackForPost(rootId)).toMatchObject([
        {
          moderation_report_id: reportId,
          ...acceptedReport,
          actor_user_id: actor.id,
          community_id: communityId,
          metadata: { entity_type: 'post', entity_id: rootId, report_reason: 'spam' },
        },
      ])
      expect((await queue()).map(row => row.id)).not.toContain(reportId)
      expect(await getModerationReportById(reportId)).toMatchObject({
        status: 'actioned',
        resolved_by_id: actor.id,
      })
      expect(await getModeratorActionRowsForTest({ communityId })).toMatchObject([
        { action_type: 'remove', actor_user_id: actor.id, post_id: rootId },
      ])
      expect((await notices()).filter(row => row.kind === 'post_removed')).toMatchObject([
        { kind: 'post_removed', community_id: communityId, target_path: '/my/removed-posts' },
      ])
      expect(
        (await listUserRemovedPosts(author.id, { includePlatform: true })).results,
      ).toMatchObject([{ post_id: rootId, post_removal_kind: 'community' }])
      const { appeal } = await createModerationAppeal(
        author,
        WEB_PROVENANCE,
        parseCreateModerationAppealInput({
          target_type: 'removal',
          target_id: rootId,
          appeal_reason: 'This follows the community rules.',
        }),
      )
      await deliverModerationAppealForTest(admin.id, appeal.id)
      await resolveModerationAppealAccept(admin, appeal.id, 'staff_or_user')
      expect(await getCommunityPostReview(communityId, rootId)).toMatchObject({
        approved_at: expect.any(Date),
        unpublished_at: null,
      })
      expect((await listUserRemovedPosts(author.id)).results).toEqual([])
      expect(await getModerationReportById(proofId)).toMatchObject({
        status: 'pending',
        reviewed_at: null,
      })
      expect((await getPostProofState(author, rootId)).proofRequestedUntil).toEqual(deadline)
    },
  )

  it('deletes a never-published community post without a removal notice or appeal', async () => {
    const { admin, author, rootId, report, notices } = await thread(true)
    const id = await report(rootId)
    await deletePost(admin, (await getPostByAny(rootId))!)
    expect(await getPostByAny(rootId)).toBeNull()
    expect(await notices()).toEqual([])
    expect((await listUserRemovedPosts(author.id, { includePlatform: true })).results).toEqual([])
    expect(await getModerationReportById(id)).toMatchObject({
      status: 'actioned',
      resolved_by_id: admin.id,
    })
  })

  it('notifies a private community member when a moderator deletes their comment', async () => {
    const { author, owner, communityId, comment } = await thread(false, 'private')
    await insertTestCommunityMember({ communityId, userId: author.id, role: 'member' })
    const id = await comment()
    await deletePost(owner, (await getPostByAny(id))!, { communityMemberRole: 'owner' })
    const inbox = await listNotifications(author.id)
    expect(Object.values(inbox.notifications)).toMatchObject([
      {
        kind: 'post_removed',
        community_id: communityId,
        target_intent: 'notifications_inbox',
        target_path: null,
      },
    ])
    expect(inbox.communities[communityId]?.name).toBeTruthy()
    expect(await getPostByAny(id)).toBeNull()
  })

  it.each(['comment', 'thread'])('stays silent for a pending %s', async pending => {
    const { admin, rootId, comment, notices } = await thread(pending === 'thread')
    const id = await comment(rootId, pending === 'comment' ? 'pending' : 'approved')
    await deletePost(admin, (await getPostByAny(id))!)
    expect(await getPostByAny(id)).toBeNull()
    expect(await notices()).toEqual([])
  })

  it.each(['post', 'comment'])(
    'dismisses reports without a notice when the author deletes their %s',
    async kind => {
      const { author, rootId, comment, report, notices } = await thread()
      const id = kind === 'post' ? rootId : await comment()
      const reportId = await report(id)
      await deletePost(author, (await getPostByAny(id))!)
      expect(await reportFeedbackForPost(id)).toEqual([])
      expect(await getModerationReportById(reportId)).toMatchObject({ status: 'dismissed' })
      expect(await notices()).toEqual([])
      expect(await getPostByAny(id)).toBeNull()
    },
  )
})
