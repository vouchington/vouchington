import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { getEmailPreferences } from '@services/users'

describe('PATCH /api/v1/my/email-preferences weekday preconditions', () => {
  it('checks the displayed weekdays before applying any part of the update', async () => {
    const user = await createTestUser()
    const request = createRequest()
    await request.authenticateAs(user)
    const patch = () => request.patch('/api/v1/my/email-preferences')
    const days = 'moderation_email_days_of_week'
    const expected = 'expected_moderation_email_days_of_week'
    await patch()
      .send({ [days]: [1, 2, 3], news_digest_frequency: 'weekly' })
      .expect(200)
    await patch()
      .send({ [days]: [2, 3], [expected]: [1, 2, 3] })
      .expect(200)
    await patch()
      .send({ [days]: [1, 2, 3, 5], [expected]: [1, 2, 3], news_digest_frequency: 'none' })
      .expect(409)
    expect(await getEmailPreferences(user.id)).toMatchObject({
      moderation_email_days_of_week: [2, 3],
      news_digest_frequency: 'weekly',
    })
    await patch()
      .send({ [expected]: [2, 3] })
      .expect(422)
  })
})
