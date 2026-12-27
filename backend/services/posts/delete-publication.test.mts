import { randomBytes, randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  beginTransaction,
  createTestUser,
  getTestPostDeletedAt,
  getPostDeletedById,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestPendingCommunityPostReview,
  insertTestCommunityAgentPrompt,
  insertTestPost,
  setPostLLMModerationContentSha256,
  getModeratorActionRowsForTest,
  insertTestModerationReport,
} from '@voucha/test-helpers'
import { holdTestCommunityPost } from '@voucha/test-helpers/entities/community-automod-effects'
import { updateTestCommunityPostReviewState } from '@voucha/test-helpers/entities/community-post-reviews'
import { waitForBlockedTestWriters } from '@voucha/test-helpers/postgres-lock-wait'
import { listNotifications } from '@services/notifications/list'
import { getModerationReportById } from '@services/moderation-reports/get-by-id'
import {
  getCommunityPostReview,
  listUserRemovedPosts,
  unpublishPost,
} from '@services/communities/publications/index'
import { getPostByAny } from './get.mts'
import { reportFeedbackForPost } from '@voucha/test-helpers/entities/moderation-training-feedbacks'
import { deletePost } from './delete.mts'

async function fixture(
  scope: 'published' | 'pending' | 'standalone',
  clearanceStatus: 'approved' | 'pending' = 'approved',
) {
  const [author, owner, admin] = await Promise.all([
    createTestUser(),
    createTestUser(),
    createTestUser({ administrator: true }),
  ])
  const { id: communityId } = await insertTestCommunity({ createdById: owner.id })
  await insertTestCommunityMember({ communityId, userId: owner.id, role: 'owner' })
  const postId = await insertTestPost({
    createdById: author.id,
    communityId: scope === 'standalone' ? undefined : communityId,
    title: randomUUID(),
    slug: randomUUID(),
    markdown: 'Discussion',
    clearanceStatus,
  })
  const review = { communityId, postId, submittedById: author.id }
  if (scope === 'published') await insertTestCommunityPostReview(review)
  if (scope === 'pending') await insertTestPendingCommunityPostReview(review)
  const post = await getPostByAny(postId)
  if (!post) throw new Error('Missing test post')
  const notices = async () =>
    Object.values((await listNotifications(author.id)).notifications).filter(
      n => n.kind === 'post_removed',
    )
  const removed = async () =>
    (await listUserRemovedPosts(author.id, { includePlatform: true })).results.map(
      row => row.post_id,
    )
  return { author, owner, admin, communityId, postId, post, notices, removed }
}

describe('administrator deletion and publication', () => {
  it.each(['community removal', 'administrator Delete'])(
    'deletes the post after a first %s',
    async first => {
      const { owner, admin, communityId, postId, post, notices, removed } =
        await fixture('published')
      const initial = await insertTestModerationReport({
        entityType: 'post',
        entityId: postId,
        reporterUserId: admin.id,
      })
      if (first === 'community removal') await unpublishPost(owner, communityId, postId)
      else await deletePost(admin, post)
      expect(await getTestPostDeletedAt(postId)).toBeNull()
      expect(await removed()).toEqual([postId])
      const reportId = await insertTestModerationReport({
        entityType: 'post',
        entityId: postId,
        reporterUserId: owner.id,
      })
      await expect(deletePost(admin, post)).rejects.toMatchObject({ status: 409 })
      expect(await getTestPostDeletedAt(postId)).toBeNull()
      await deletePost(admin, (await getPostByAny(postId))!, { expectedRemoved: true })
      expect(await getTestPostDeletedAt(postId)).toBeInstanceOf(Date)
      expect(await getPostDeletedById(postId)).toMatchObject({ deleted_by_id: admin.id })
      expect(await removed()).toEqual([])
      expect(await reportFeedbackForPost(postId)).toMatchObject(
        [initial, reportId]
          .toSorted()
          .map(moderation_report_id => ({ moderation_report_id, human_action: 'report_actioned' })),
      )
      expect(await notices()).toHaveLength(1)
      expect(await getModerationReportById(reportId)).toMatchObject({
        status: 'actioned',
        resolved_by_id: admin.id,
      })
    },
  )

  it('keeps a post held by Automod appealable on administrator Delete', async () => {
    const { admin, owner, communityId, postId, post, notices, removed } = await fixture('published')
    const contentSha256 = randomBytes(32)
    await setPostLLMModerationContentSha256(postId, contentSha256)
    const rule = await insertTestCommunityAgentPrompt({ communityId, createdById: owner.id })
    expect(
      await holdTestCommunityPost({
        communityId,
        postId,
        contentSha256,
        ruleId: rule.id,
        ruleText: rule.prompt,
      }),
    ).toBe(true)
    const reportId = await insertTestModerationReport({
      entityType: 'post',
      entityId: postId,
      reporterUserId: owner.id,
    })
    expect(await deletePost(admin, post)).toBe('removed_from_community')
    expect(await getModerationReportById(reportId)).toMatchObject({
      status: 'actioned',
      resolved_by_id: admin.id,
    })
    expect(await getTestPostDeletedAt(postId)).toBeNull()
    expect(await getCommunityPostReview(communityId, postId)).toMatchObject({
      unpublished_at: expect.any(Date),
      rejected_at: null,
    })
    expect(await removed()).toEqual([postId])
    expect(await notices()).toMatchObject([
      { community_id: communityId, target_path: '/my/removed-posts' },
    ])
    expect(
      (await getModeratorActionRowsForTest({ communityId })).filter(
        row => row.action_type === 'remove',
      ),
    ).toMatchObject([{ actor_user_id: admin.id, post_id: postId }])
  })

  it('does not turn a concurrent removal into a second Delete', async () => {
    const { admin, communityId, postId, post } = await fixture('published')
    await using query = await beginTransaction()
    await updateTestCommunityPostReviewState(
      { communityId, postId, unpublishedAt: new Date() },
      { query },
    )
    const deleting = Promise.allSettled([deletePost(admin, post)])
    try {
      await waitForBlockedTestWriters(query, 'unpublishOnDelete', 1)
    } finally {
      await query.commit()
      expect(await deleting).toMatchObject([{ status: 'rejected', reason: { status: 409 } }])
    }
    expect(await getTestPostDeletedAt(postId)).toBeNull()
  })

  it('waits for an in-flight approval before choosing how to remove a pending post', async () => {
    const { admin, communityId, postId, post, notices, removed } = await fixture('pending')
    await using query = await beginTransaction()
    await updateTestCommunityPostReviewState(
      { communityId, postId, approvedAt: new Date() },
      { query },
    )
    const deleting = deletePost(admin, post)
    try {
      await waitForBlockedTestWriters(query, 'unpublishOnDelete', 1)
    } finally {
      await query.commit()
      await deleting
    }
    expect(await getTestPostDeletedAt(postId)).toBeNull()
    expect(await removed()).toEqual([postId])
    expect(await notices()).toMatchObject([
      { community_id: communityId, target_path: '/my/removed-posts' },
    ])
  })

  it.each(['admin', 'author', 'pending'])(
    'deletes a post outside communities (%s)',
    async scenario => {
      const { admin, author, owner, postId, post, notices, removed } = await fixture(
        'standalone',
        scenario === 'pending' ? 'pending' : 'approved',
      )
      const reportId = await insertTestModerationReport({
        entityType: 'post',
        entityId: postId,
        reporterUserId: owner.id,
      })
      await deletePost(scenario === 'author' ? author : admin, post)
      expect(await getModerationReportById(reportId)).toMatchObject(
        scenario === 'author'
          ? { status: 'dismissed' }
          : { status: 'actioned', resolved_by_id: admin.id },
      )
      expect(await getTestPostDeletedAt(postId)).toBeInstanceOf(Date)
      expect(await removed()).toEqual([])
      expect(await reportFeedbackForPost(postId)).toMatchObject(
        scenario === 'author'
          ? []
          : [
              {
                moderation_report_id: reportId,
                actor_user_id: admin.id,
                community_id: null,
                label: 'accepted',
              },
            ],
      )
      expect(await notices()).toMatchObject(
        scenario === 'admin'
          ? [
              {
                post_id: postId,
                community_id: null,
                target_path: '/my/notifications',
                target_intent: null,
              },
            ]
          : [],
      )
    },
  )
})
