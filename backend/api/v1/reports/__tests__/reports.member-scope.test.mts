import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCommunity,
  insertTestCommunityPostReview,
  insertTestModerationReport,
  insertTestPost,
  reviewTestModerationReports,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'

type ReportRow = Record<string, unknown> & { id: string }

describe('GET /api/v1/reports member scope and resolved outcomes', () => {
  it('scopes member reports to the signed-in reporter, supports status=all and mine=true, and preserves unpublished community post titles', async () => {
    const [adminUser, reporterA, reporterB, author] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser(),
      createTestUser(),
      createTestUser(),
    ])
    const suffix = crypto.randomUUID().slice(0, 8)
    const community = await insertTestCommunity({
      createdById: author.id,
      name: `Report Scope Comm ${suffix}`,
      slug: `report-scope-comm-${suffix}`,
      visibility: 'public',
    })
    const removedTitle = `Removed Community Post ${suffix}`
    const [pendingPostId, removedPostId, otherPostId, adminOwnPostId] = await Promise.all([
      insertTestPost({
        createdById: author.id,
        slug: `report-scope-pending-${suffix}`,
        title: `Pending Post ${suffix}`,
        markdown: 'body',
      }),
      insertTestPost({
        createdById: author.id,
        slug: `report-scope-removed-${suffix}`,
        title: removedTitle,
        markdown: 'body',
        communityId: community.id,
      }),
      insertTestPost({
        createdById: author.id,
        slug: `report-scope-other-${suffix}`,
        title: `Other User Post ${suffix}`,
        markdown: 'body',
      }),
      insertTestPost({
        createdById: author.id,
        slug: `report-scope-admin-${suffix}`,
        title: `Admin Own Report Post ${suffix}`,
        markdown: 'body',
      }),
    ])
    await insertTestCommunityPostReview({ communityId: community.id, postId: removedPostId })
    const [pendingReportId, reviewedReportId, otherReportId, adminOwnReportId] = await Promise.all([
      insertTestModerationReport({
        reporterUserId: reporterA.id,
        entityType: 'post',
        entityId: pendingPostId,
        reason: 'spam',
      }),
      insertTestModerationReport({
        reporterUserId: reporterA.id,
        entityType: 'post',
        entityId: removedPostId,
        reason: 'spam',
      }),
      insertTestModerationReport({
        reporterUserId: reporterB.id,
        entityType: 'post',
        entityId: otherPostId,
        reason: 'harassment',
      }),
      insertTestModerationReport({
        reporterUserId: adminUser.id,
        entityType: 'post',
        entityId: adminOwnPostId,
        reason: 'spam',
      }),
    ])
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId: removedPostId,
      unpublishedAt: new Date(),
    })
    await reviewTestModerationReports([reviewedReportId])

    const memberRequest = createRequest()
    await memberRequest.authenticateAs(reporterA)
    const allResponse = await memberRequest
      .get('/api/v1/reports')
      .query({ status: 'all', limit: 50 })
      .expect(200)
    const returnedIds = (allResponse.body.results as ReportRow[]).map(row => row.id)
    expect(returnedIds).toContain(pendingReportId)
    expect(returnedIds).toContain(reviewedReportId)
    expect(returnedIds).not.toContain(otherReportId)

    const removedRow = (allResponse.body.results as ReportRow[]).find(
      row => row.id === reviewedReportId,
    )
    expect(removedRow).toMatchObject({
      status: 'reviewed',
      target_label: removedTitle,
      target_path: null,
      target_content: { kind: 'post', text: removedTitle },
    })

    const staffMineRequest = createRequest()
    await staffMineRequest.authenticateAs(adminUser)
    const staffMineResponse = await staffMineRequest
      .get('/api/v1/reports')
      .query({ mine: 'true', status: 'all', limit: 50 })
      .expect(200)
    const staffMineIds = (staffMineResponse.body.results as ReportRow[]).map(row => row.id)
    expect(staffMineIds).toContain(adminOwnReportId)
    expect(staffMineIds).not.toContain(pendingReportId)
    expect(staffMineIds).not.toContain(otherReportId)
  })
})
