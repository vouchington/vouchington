import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createStaffResolutionFixture } from '@voucha/test-helpers/staff-resolution-history'
import { approveReviewDispute } from '@services/review-disputes/approve-dispute'
import { updateReviewDisputeDraft } from '@services/review-disputes/update-dispute-draft'
import { sendApprovedReviewDisputeResolution } from '@services/review-disputes/send-dispute-resolution'
import { getActiveAnnotationForPost } from '@services/review-disputes/annotations'
import { resolveReviewDisputeTool } from '../../../../mcp/admin/disputes-resolution.mts'
import { adminDisputesLifecycleTools } from '../../../../mcp/admin/disputes-lifecycle.mts'

const publicResponse = '  Recorded response.  '

async function approveResponse() {
  const staff = await createTestUser({ administrator: true })
  const { id, postId } = await createStaffResolutionFixture('dispute', false)
  await updateReviewDisputeDraft(staff.id, id, { publicResponse })
  await approveReviewDispute(staff.id, id)
  return { staff, id, postId }
}

describe('approved dispute response', () => {
  it('refuses a REST edit after approval', async () => {
    const { staff, id } = await approveResponse()
    const request = createRequest()
    await request.authenticateAs(staff)
    await request.patch(`/api/v1/disputes/${id}`).send({ public_response: 'Edited' }).expect(404)
  })
  it('refuses an MCP edit after approval', async () => {
    const { staff, id } = await approveResponse()
    const tool = adminDisputesLifecycleTools.find(t => t.schema.name === 'draft_dispute_response')!
    await expect(tool.function(staff)({ id, public_response: 'Edited' })).rejects.toMatchObject({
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
