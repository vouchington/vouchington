import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityMember,
  insertTestCommunityPostReview,
  insertTestModerationReport,
  insertTestPendingCommunityPostReview,
  insertTestPost,
  setTestCommunityPostReviewAutomodFlag,
} from '@voucha/test-helpers'
import type { Community } from '@services/communities/types'
import type { PrivateUser } from '@services/users/types'

describe('community pending reports review flags', () => {
  let moderator: PrivateUser
  let reporter: PrivateUser
  let author: PrivateUser
  let community: Community

  beforeAll(async () => {
    moderator = await createTestUser()
    reporter = await createTestUser()
    author = await createTestUser()
    community = await insertTestCommunity({ createdById: (await createTestUser()).id })
    await insertTestCommunityMember({
      communityId: community.id,
      userId: moderator.id,
      role: 'moderator',
    })
  })

  it('marks reports for currently pending community reviews and automod holds', async () => {
    const createCommunityPost = () =>
      insertTestPost({
        createdById: author.id,
        slug: `community-report-post-${crypto.randomUUID().slice(0, 8)}`,
        title: 'Community report target',
        markdown: 'Body',
        communityId: community.id,
      })

    const pendingPostId = await createCommunityPost()
    const heldPostId = await createCommunityPost()
    const approvedPostId = await createCommunityPost()
    await insertTestPendingCommunityPostReview({
      communityId: community.id,
      postId: pendingPostId,
      submittedById: moderator.id,
    })
    await insertTestPendingCommunityPostReview({
      communityId: community.id,
      postId: heldPostId,
      submittedById: moderator.id,
    })
    await setTestCommunityPostReviewAutomodFlag({
      postId: heldPostId,
      action: 'hold',
    })
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId: approvedPostId,
      submittedById: moderator.id,
    })
    const pendingReportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: pendingPostId,
    })
    const heldReportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: heldPostId,
    })
    const approvedReportId = await insertTestModerationReport({
      reporterUserId: reporter.id,
      entityType: 'post',
      entityId: approvedPostId,
    })
    const request = createRequest()
    await request.authenticateAs(moderator)

    const response = await request
      .get(`/api/v1/communities/${community.slug}/reports/pending`)
      .expect(200)

    const byId = new Map(
      (
        response.body.reports as Array<{
          id: string
          target_pending_community_review: boolean
          target_automod_held: boolean
        }>
      ).map(report => [report.id, report]),
    )
    expect(byId.get(pendingReportId)?.target_pending_community_review).toBe(true)
    expect(byId.get(pendingReportId)?.target_automod_held).toBe(false)
    expect(byId.get(heldReportId)?.target_pending_community_review).toBe(true)
    expect(byId.get(heldReportId)?.target_automod_held).toBe(true)
    expect(byId.get(approvedReportId)?.target_pending_community_review).toBe(false)
    expect(byId.get(approvedReportId)?.target_automod_held).toBe(false)
  })
})
