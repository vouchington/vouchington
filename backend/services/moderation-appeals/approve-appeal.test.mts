import { describe, it, expect } from 'vitest'
import { createTestUser } from '@voucha/test-helpers'
import { setTestApprovedAppealResponse } from '@voucha/test-helpers/entities/moderation-appeals'
import { readAdminWorkflowLifecycle } from '@voucha/test-helpers/admin-workflow-fixtures'
import { createStaffResolutionFixture } from '@voucha/test-helpers/staff-resolution-history'
import { approveModerationAppeal } from './approve-appeal.mts'
import { sendApprovedModerationAppealResolution } from './send-appeal-resolution.mts'
import { updateModerationAppealDraft } from './update-appeal-draft.mts'
import { getModerationAppealByIdFromPrimary } from './get.mts'

describe('approving a reviewed response', () => {
  it('rejects stale and repeated approvals without changing attribution or history', async () => {
    const { actorId, id } = await createStaffResolutionFixture('appeal', false)
    const other = await createTestUser()
    const response = 'We reviewed your appeal.\n\nWe reversed the original decision.'
    await updateModerationAppealDraft(actorId, id, { publicResponse: response })
    const before = await readAdminWorkflowLifecycle('appeal', id)
    await expect(
      approveModerationAppeal(other.id, id, 'We upheld the original decision.'),
    ).rejects.toMatchObject({ status: 409 })
    expect(await readAdminWorkflowLifecycle('appeal', id)).toEqual(before)
    expect(await getModerationAppealByIdFromPrimary(id)).toMatchObject({
      approved_at: null,
      approved_by_id: null,
    })
    const approved = await approveModerationAppeal(actorId, id, response)
    const after = await readAdminWorkflowLifecycle('appeal', id)
    expect(after).toHaveLength(before.length + 1)
    await expect(approveModerationAppeal(other.id, id, response)).rejects.toMatchObject({
      status: 409,
    })
    expect(await readAdminWorkflowLifecycle('appeal', id)).toEqual(after)
    expect(await getModerationAppealByIdFromPrimary(id)).toMatchObject({
      approved_at: approved.approved_at,
      approved_by_id: actorId,
      public_response: response,
    })
  })
  it.each(['   ', '\t', '\n\r\n'])(
    'refuses to approve or deliver whitespace %j',
    async response => {
      const { actorId, id } = await createStaffResolutionFixture('appeal', false)
      await updateModerationAppealDraft(actorId, id, { publicResponse: response })
      const before = await readAdminWorkflowLifecycle('appeal', id)
      await expect(approveModerationAppeal(actorId, id, response)).rejects.toMatchObject({
        status: 422,
      })
      await setTestApprovedAppealResponse(id, actorId, response)
      await expect(sendApprovedModerationAppealResolution(actorId, id)).rejects.toMatchObject({
        status: 422,
      })
      expect(await readAdminWorkflowLifecycle('appeal', id)).toEqual(before)
      expect(await getModerationAppealByIdFromPrimary(id)).toMatchObject({ sent_at: null })
    },
  )
})
