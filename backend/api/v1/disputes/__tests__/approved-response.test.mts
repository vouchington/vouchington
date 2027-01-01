import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { readAdminWorkflowLifecycle } from '@voucha/test-helpers/admin-workflow-fixtures'
import {
  createStaffResolutionFixture,
  readStaffResolutionState,
} from '@voucha/test-helpers/staff-resolution-history'
import { approveReviewDispute } from '@services/review-disputes/approve-dispute'
import { updateReviewDisputeDraft } from '@services/review-disputes/update-dispute-draft'
import { sendApprovedReviewDisputeResolution } from '@services/review-disputes/send-dispute-resolution'
import { getActiveAnnotationForPost } from '@services/review-disputes/annotations'
import { resolveReviewDisputeTool } from '../../../../mcp/admin/disputes-resolution.mts'
import { draftDisputeResponseTool } from '../../../../mcp/admin/disputes-lifecycle.mts'

const publicResponse = '  Recorded response.  '

async function approveResponse() {
  const staff = await createTestUser({ administrator: true })
  const { id, postId } = await createStaffResolutionFixture('dispute', false)
  await updateReviewDisputeDraft(staff.id, id, { publicResponse })
  await approveReviewDispute(staff.id, id, publicResponse)
  return { staff, id, postId }
}

describe('approved dispute response', () => {
  it('rejects stale reviews and preserves the first approval and audit entry through delivery', async () => {
    const [first, second, { id }] = await Promise.all([
      createTestUser({ administrator: true }),
      createTestUser({ administrator: true }),
      createStaffResolutionFixture('dispute', false),
    ])
    const request = createRequest()
    await request.authenticateAs(first)
    const path = `/api/v1/disputes/${id}/approval`
    await updateReviewDisputeDraft(first.id, id, { publicResponse: 'Original response' })
    await updateReviewDisputeDraft(second.id, id, { publicResponse })
    await request.post(path).send({ public_response: 'Original response' }).expect(409)
    expect(await readStaffResolutionState('dispute', id)).toMatchObject({
      public_response: publicResponse,
      approved_at: null,
      approved_by_id: null,
    })
    const result = await request.post(path).send({ public_response: publicResponse }).expect(200)
    expect(result.body.dispute.approved_by_id).toBe(first.id)
    const approved = await readStaffResolutionState('dispute', id)
    await expect(approveReviewDispute(second.id, id, publicResponse)).rejects.toMatchObject({
      status: 409,
    })
    expect(await readStaffResolutionState('dispute', id)).toEqual(approved)
    const history = await readAdminWorkflowLifecycle('dispute', id)
    expect(history.filter(entry => entry.change_type === 'approve')).toEqual([
      expect.objectContaining({ changed_by_id: first.id }),
    ])
    const sent = await sendApprovedReviewDisputeResolution(first.id, id)
    expect(sent.public_response).toBe(publicResponse)
    expect(sent.sent_at).not.toBeNull()
  })

  it('refuses a REST edit after approval', async () => {
    const { staff, id } = await approveResponse()
    const request = createRequest()
    await request.authenticateAs(staff)
    await request.patch(`/api/v1/disputes/${id}`).send({ public_response: 'Edited' }).expect(404)
  })
  it('refuses an MCP edit after approval', async () => {
    const { staff, id } = await approveResponse()
    await expect(
      draftDisputeResponseTool.function(staff)({ id, public_response: 'Edited' }),
    ).rejects.toMatchObject({
      status: 404,
    })
  })
  it.each(['REST', 'MCP'])('publishes the exact delivered response through %s', async channel => {
    const { staff, id, postId } = await approveResponse()
    await sendApprovedReviewDisputeResolution(staff.id, id)
    if (channel === 'REST') {
      const request = createRequest()
      await request.authenticateAs(staff)
      await request
        .post(`/api/v1/disputes/${id}/resolution`)
        .send({ action: 'annotate' })
        .expect(200)
    } else {
      await resolveReviewDisputeTool.function(staff)({ id, action: 'annotate' })
    }
    expect((await getActiveAnnotationForPost(staff, postId!))?.body_text).toBe(publicResponse)
  })
})
