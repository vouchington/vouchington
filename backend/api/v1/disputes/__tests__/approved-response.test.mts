import { describe, expect, it } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createStaffResolutionFixture } from '@voucha/test-helpers/staff-resolution-history'
import { approveReviewDispute } from '@services/review-disputes/approve-dispute'
import { updateReviewDisputeDraft } from '@services/review-disputes/update-dispute-draft'
import { adminDisputesLifecycleTools } from '../../../../mcp/admin/disputes-lifecycle.mts'

const publicResponse = '  Recorded response.  '

async function approveResponse() {
  const staff = await createTestUser({ administrator: true })
  const { id } = await createStaffResolutionFixture('dispute', false)
  await updateReviewDisputeDraft(staff.id, id, { publicResponse })
  await approveReviewDispute(staff.id, id)
  return { staff, id }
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
})
