import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestReviewDispute,
  sendTestReviewDisputeResponse,
  insertTestCommunity,
  insertTestCommunityPostReview,
  insertTestTopic,
  insertTestPost,
  insertTestPostReview,
  updateTestCommunityPostReviewState,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { createTopicClaim } from '@services/topic-claims/create'
import { adminVerifyTopicClaim } from '@services/topic-claims/admin-verify'
import { parseCreateReviewDisputeInput } from '@services/review-disputes/parse'
import { createReviewDispute } from '@services/review-disputes/create'
import { listReviewDisputePage } from '@services/review-disputes/list-page'
import { filterReviewDisputePostContentForViewer } from '@services/posts/filter-review-dispute-post-content'
import { encodeScopedUuidCursor } from '@modules/pagination'

async function makeDisputeSetup(options?: {
  broadcast?: 'everyone' | 'followers' | 'mutual_followers' | 'users'
  clearanceStatus?: 'approved' | 'rejected'
  privacy?: 'public' | 'private'
  unpublished?: boolean
  untitled?: boolean
}) {
  const staff = await createTestUser({ administrator: true })
  const creator = await createTestUser()
  const topicId = await insertTestTopic({
    name: `List API Topic ${crypto.randomUUID().slice(0, 8)}`,
    slug: `list-api-topic-${crypto.randomUUID().slice(0, 8)}`,
    createdById: creator.id,
  })
  const claimant = await createTestUser()
  const { claim } = await createTopicClaim(claimant.id, {
    topicId,
    claimedRole: 'Issuer',
    evidence: '',
  })
  await adminVerifyTopicClaim(staff.id, claim.id)
  const reviewer = await createTestUser()
  const community = options?.unpublished
    ? await insertTestCommunity({
        name: `List API Community ${crypto.randomUUID().slice(0, 8)}`,
        slug: `list-api-community-${crypto.randomUUID().slice(0, 8)}`,
        createdById: reviewer.id,
        visibility: 'public',
      })
    : null
  const postId = await insertTestPost({
    title: options?.untitled ? '' : `List API Post ${crypto.randomUUID().slice(0, 8)}`,
    slug: `list-api-post-${crypto.randomUUID().slice(0, 8)}`,
    createdById: reviewer.id,
    markdown: 'Bad review content for list test.',
    postType: 'review',
    broadcast: options?.broadcast,
    clearanceStatus: options?.clearanceStatus,
    communityId: community?.id,
    privacy: options?.privacy,
  })
  await insertTestPostReview(postId, topicId, 1)
  if (community) {
    await insertTestCommunityPostReview({
      communityId: community.id,
      postId,
      submittedById: reviewer.id,
    })
    await updateTestCommunityPostReviewState({
      communityId: community.id,
      postId,
      unpublishedAt: new Date(),
    })
  }
  const input = parseCreateReviewDisputeInput({
    post_id: postId,
    reason: 'factually_inaccurate',
    claim_text: `List API dispute ${crypto.randomUUID()}`,
  })
  const { dispute } = await createReviewDispute(claimant, input)
  return { staff, claimant, dispute, topicId, postId, reviewer }
}

describe('GET /api/v1/disputes', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
  })

  it('returns full fields for staff, redacted for non-staff', async () => {
    const { dispute, claimant, topicId, postId } = await makeDisputeSetup()

    const staffRequest = createRequest()
    await staffRequest.authenticateAs(staffUser)
    const staffResponse = await staffRequest.get('/api/v1/disputes').expect(200)
    const staffDispute = staffResponse.body.disputes.find(
      (d: { id: string }) => d.id === dispute.id,
    )
    for (const row of staffResponse.body.disputes) expect(row.status).toBe('pending')
    expect(staffDispute).toBeDefined()
    expect(staffDispute.post_content).toEqual({
      text: expect.stringContaining('List API Post'),
      declared_language: null,
      lingua_rs_detected_language: null,
    })
    // staff sees private fields
    expect(Object.hasOwn(staffDispute, 'disputant_user_id')).toBe(true)
    // staff list rows are summaries; claim text and context load from the detail route
    expect(staffDispute.claim_text).toBeUndefined()
    expect(staffDispute.staff_context).toBeUndefined()
    expect(staffDispute.post_slug).toEqual(expect.stringContaining('list-api-post-'))
    expect(staffDispute.disputant).toMatchObject({ id: claimant.id, username: claimant.username })
    const staffDetail = await staffRequest.get(`/api/v1/disputes/${dispute.id}`).expect(200)
    expect(staffDetail.body.dispute.claim_text).toEqual(expect.any(String))
    expect(staffDetail.body.dispute.staff_context.review.post.id).toBe(postId)
    expect(staffDetail.body.dispute.staff_context.review.topic.id).toBe(topicId)

    const memberRequest = createRequest()
    await memberRequest.authenticateAs(claimant)
    const memberResponse = await memberRequest.get('/api/v1/disputes').expect(200)
    expect(Array.isArray(memberResponse.body.disputes)).toBe(true)
    expect(memberResponse.body.page_info).toBeDefined()
    expect(typeof memberResponse.body.page_info.has_next_page).toBe('boolean')
    const memberDispute = memberResponse.body.disputes.find(
      (d: { id: string }) => d.id === dispute.id,
    )
    expect(memberDispute).toBeDefined()
    // non-staff must not see private fields
    expect(memberDispute.disputant_user_id).toBeUndefined()
    expect(memberDispute.claim_text).toBeUndefined()
    expect(memberDispute.staff_context).toBeUndefined()
    expect(memberDispute.post_content).toEqual(staffDispute.post_content)
    const rawMemberJson = JSON.stringify(memberResponse.body)
    expect(rawMemberJson).not.toContain('"staff_context"')
    expect(rawMemberJson).not.toContain('"disputant"')
    expect(memberDispute).not.toHaveProperty('review')
  })

  it.each([
    {
      name: 'private mutual-followers-only',
      broadcast: 'mutual_followers' as const,
      privacy: 'private' as const,
    },
    {
      name: 'followers-only',
      broadcast: 'followers' as const,
      privacy: 'private' as const,
    },
    { name: 'rejected', clearanceStatus: 'rejected' as const },
    { name: 'unpublished', unpublished: true },
    {
      name: 'untitled private review',
      privacy: 'private' as const,
      broadcast: 'followers' as const,
      untitled: true,
    },
  ])(
    'hides $name disputed-review content from an unauthorized member while preserving staff access',
    async options => {
      const { staff, claimant, dispute, reviewer } = await makeDisputeSetup(options)

      const memberRequest = createRequest()
      await memberRequest.authenticateAs(claimant)
      const memberList = await memberRequest.get('/api/v1/disputes').expect(200)
      const memberListDispute = memberList.body.disputes.find(
        (candidate: { id: string }) => candidate.id === dispute.id,
      )
      expect(memberListDispute?.post_content).toBeNull()
      expect(memberListDispute?.post_label).toBe('review')
      const memberDetail = await memberRequest.get(`/api/v1/disputes/${dispute.id}`).expect(200)
      expect(memberDetail.body.dispute.post_content).toBeNull()
      expect(memberDetail.body.dispute.post_label).toBe('review')

      const ownerRequest = createRequest()
      await ownerRequest.authenticateAs(reviewer)
      await ownerRequest.get(`/api/v1/disputes/${dispute.id}`).expect(404)

      const staffRequest = createRequest()
      await staffRequest.authenticateAs(staff)
      const staffDetail = await staffRequest.get(`/api/v1/disputes/${dispute.id}`).expect(200)
      expect(staffDetail.body.dispute.post_content === null).toBe(!!options.untitled)
      expect(typeof staffDetail.body.dispute.post_content?.text).toBe(
        options.untitled ? 'undefined' : 'string',
      )
      expect(staffDetail.body.dispute.post_label).toEqual(expect.any(String))
      expect(staffDetail.body.dispute.post_label.startsWith('list-api-post-')).toBe(
        !!options.untitled,
      )
    },
  )

  it('clears the post slug with the label and content for a viewer who cannot see the post', async () => {
    const { dispute, reviewer, staff } = await makeDisputeSetup({ unpublished: true })
    const page = await listReviewDisputePage({ audience: 'staff', limit: 100 })
    const row = page.disputes.find(candidate => candidate.id === dispute.id)
    expect(row?.post_slug).toEqual(expect.stringContaining('list-api-post-'))

    const [hidden] = await filterReviewDisputePostContentForViewer(reviewer, [row!])
    expect(hidden).toMatchObject({ post_content: null, post_label: 'review', post_slug: null })
    const [visible] = await filterReviewDisputePostContentForViewer(staff, [row!])
    expect(visible!.post_slug).toBe(row!.post_slug)
  })

  it('filters by status param (dismissed returns no pending disputes)', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request.get('/api/v1/disputes?status=dismissed').expect(200)
    expect(Array.isArray(response.body.disputes)).toBe(true)
    for (const d of response.body.disputes) {
      expect(d.status).toBe('dismissed')
    }
  })

  it('pages from pending to a delivered decision and keeps both private to the filer', async () => {
    const { claimant, dispute } = await makeDisputeSetup()
    await sendTestReviewDisputeResponse({
      disputeId: dispute.id,
      resolutionAction: 'dismiss',
      publicResponse: 'The review stands.',
    })
    const { postId, topicId } = await makeDisputeSetup()
    const pendingId = await insertTestReviewDispute({
      postId,
      topicId,
      disputantUserId: claimant.id,
    })
    const request = createRequest()
    await request.authenticateAs(claimant)
    const path = '/api/v1/disputes?mine=true&limit=1'
    const first = await request.get(path).expect(200)
    expect(first.body.disputes).toMatchObject([{ id: pendingId, status: 'pending' }])
    expect(first.body.page_info.has_next_page).toBe(true)
    const after = encodeURIComponent(first.body.page_info.end_cursor)
    const next = await request.get(`${path}&after=${after}`).expect(200)
    expect(next.body.disputes).toMatchObject([
      {
        id: dispute.id,
        status: 'dismissed',
        resolution_action: 'dismiss',
        public_response: 'The review stands.',
      },
    ])
    expect(next.body.disputes[0]).not.toHaveProperty('disputant_user_id')
    expect(next.body.page_info.has_next_page).toBe(false)
    const unfiltered = await request.get('/api/v1/disputes').expect(200)
    expect(unfiltered.body.disputes).toMatchObject([{ id: pendingId }, { id: dispute.id }])
    const unknown = await request.get('/api/v1/disputes?status=unknown').expect(200)
    expect(unknown.body.disputes).toMatchObject([{ id: pendingId }])
    await request.get(`${path}&status=pending&after=${after}`).expect(400)
    const other = createRequest()
    await other.authenticateAs(regularUser)
    for (const suffix of ['', '?mine=true', '?status=dismissed']) {
      const response = await other.get(`/api/v1/disputes${suffix}`).expect(200)
      expect(response.body.disputes).toEqual([])
    }
    await other.get(`${path}&after=${after}`).expect(400)
    await other.get(`/api/v1/disputes/${dispute.id}`).expect(404)
  })

  it('respects limit param', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request.get('/api/v1/disputes?limit=1').expect(200)
    expect(response.body.disputes.length).toBeLessThanOrEqual(1)
  })

  it('rejects member-audience and malformed cursors on the staff list', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const wrongScope = encodeScopedUuidCursor(
      crypto.randomUUID(),
      'disputes:pending:member:all:id-desc',
    )
    await request.get(`/api/v1/disputes?after=${encodeURIComponent(wrongScope)}`).expect(400)
    await request.get('/api/v1/disputes?after=not-a-cursor').expect(400)
  })
})
