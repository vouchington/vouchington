import { readStaffActionHistory } from '@voucha/test-helpers/staff-action-history'
import { describe, it, expect, beforeAll } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import type { PrivateUser } from '@services/users/types'
import { createTestUser } from '@voucha/test-helpers'
import {
  makeDisputeFixture,
  expectEnrichedStaffContext,
} from '@voucha/test-helpers/dispute-resolution'
import { updateReviewDisputeDraft } from '@services/review-disputes/update-dispute-draft'
import { approveReviewDispute } from '@services/review-disputes/approve-dispute'
type ReviewDispute = Awaited<ReturnType<typeof makeDisputeFixture>>['dispute']
describe('GET /api/v1/disputes/:id — tiered view', () => {
  let staffUser: PrivateUser
  let claimant: PrivateUser
  let dispute: ReviewDispute

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    const fixture = await makeDisputeFixture(staffUser.id)
    dispute = fixture.dispute
    claimant = fixture.claimant
  })

  it('staff sees private fields', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request.get(`/api/v1/disputes/${dispute.id}`).expect(200)
    expect(response.body.dispute.disputant_user_id).toBeDefined()
    expect(response.body.dispute.claim_text).toBeDefined()
    expect(response.body.dispute.post_content).toMatchObject({
      text: expect.any(String),
      declared_language: null,
      lingua_rs_detected_language: null,
    })
    expectEnrichedStaffContext(response.body.dispute)
  })

  it('claimant sees redacted dispute (no private fields)', async () => {
    const request = createRequest()
    await request.authenticateAs(claimant)
    const response = await request.get(`/api/v1/disputes/${dispute.id}`).expect(200)
    expect(response.body.dispute.disputant_user_id).toBeUndefined()
    expect(response.body.dispute.claim_text).toBeUndefined()
    expect(response.body.dispute.staff_context).toBeUndefined()
    expect(response.body.dispute.post_content).toMatchObject({ text: expect.any(String) })
    const rawMemberJson = JSON.stringify(response.body)
    expect(rawMemberJson).not.toContain('"staff_context"')
    expect(rawMemberJson).not.toContain('"disputant"')
    expect(rawMemberJson).not.toContain('"review"')
  })
})

describe('POST /api/v1/disputes/:id/resolution-drafts — staff rerun', () => {
  let staffUser: PrivateUser
  let regularUser: PrivateUser

  beforeAll(async () => {
    staffUser = await createTestUser({ administrator: true })
    regularUser = await createTestUser()
  })

  it('returns 403 for non-staff', async () => {
    const request = createRequest()
    await request.authenticateAs(regularUser)
    await request.post(`/api/v1/disputes/${crypto.randomUUID()}/resolution-drafts`).expect(403)
  })

  it('returns 404 for unknown dispute', async () => {
    const request = createRequest()
    await request.authenticateAs(staffUser)
    const response = await request
      .post(`/api/v1/disputes/${crypto.randomUUID()}/resolution-drafts`)
      .expect(404)
    expect(response.body.message).toBe('Dispute not found')
  })

  it('records a durable request and outcome for a queued rerun', async () => {
    const { dispute } = await makeDisputeFixture(staffUser.id)
    const request = createRequest()
    await request.authenticateAs(staffUser)
    await request.post(`/api/v1/disputes/${dispute.id}/resolution-drafts`).expect(202)
    const history = (await readStaffActionHistory(staffUser.id)).filter(
      row =>
        row.action_type === 'dispute_resolution_draft_rerun' &&
        row.review_dispute_id === dispute.id,
    )
    expect(history).toHaveLength(2)
    expect(history[0]).toMatchObject({ metadata: { phase: 'requested' } })
    expect(history[1]).toMatchObject({
      operation_request_action_id: history[0]!.id,
      metadata: { phase: 'finished', outcome: 'succeeded' },
    })
  })

  it('rejects an approved pending dispute before enqueueing a rerun', async () => {
    const { dispute } = await makeDisputeFixture(staffUser.id)
    await updateReviewDisputeDraft(staffUser.id, dispute.id, {
      publicResponse: 'Approved response.',
    })
    await approveReviewDispute(staffUser.id, dispute.id, 'Approved response.')
    const request = createRequest()
    await request.authenticateAs(staffUser)

    await request.post(`/api/v1/disputes/${dispute.id}/resolution-drafts`).expect(422)
  })
})
