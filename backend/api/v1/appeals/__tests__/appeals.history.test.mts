import { describe, it, expect } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser, insertTestUserWarning, WEB_PROVENANCE } from '@voucha/test-helpers'
import type { PrivateUser } from '@services/users/types'
import { createModerationAppeal } from '@services/moderation-appeals/create'
import { parseCreateModerationAppealInput } from '@services/moderation-appeals/parse'
import { dismissModerationAppeal } from '@services/moderation-appeals/dismiss-appeal'
import { deliverModerationAppealForTest } from '@voucha/test-helpers/services/moderation-appeals/resolution.fixtures'

describe('My Appeals', () => {
  it('pages from a pending appeal to a delivered decision in member history', async () => {
    const staff = await createTestUser({ administrator: true })
    async function createAppeal(reason: string, target: PrivateUser) {
      const warning = await insertTestUserWarning({
        userId: target.id,
        issuedById: staff.id,
        reason: 'spam',
      })
      const input = parseCreateModerationAppealInput({
        target_type: 'warning',
        target_id: warning.id,
        appeal_reason: reason,
      })
      const { appeal } = await createModerationAppeal(target, WEB_PROVENANCE, input)
      return appeal
    }
    const owner = await createTestUser()
    const decided = await createAppeal('Older appeal', owner)
    await deliverModerationAppealForTest(staff.id, decided.id)
    await dismissModerationAppeal(staff.id, decided.id, 'staff_or_user')
    const pending = await createAppeal('Newer appeal', owner)
    const request = createRequest()
    await request.authenticateAs(owner)
    const url = '/api/v1/appeals?mine=true&limit=1'
    const first = await request.get(url).expect(200)
    expect(first.body.appeals).toMatchObject([{ id: pending.id, status: 'pending' }])
    const last = await request
      .get(url)
      .query({ after: first.body.page_info.end_cursor })
      .expect(200)
    expect(last.body.appeals).toMatchObject([
      { id: decided.id, status: 'dismissed', public_response: expect.any(String) },
    ])
    expect(last.body.appeals[0]).not.toHaveProperty('appellant_user_id')
    expect(last.body.page_info.has_next_page).toBe(false)
  })
})
