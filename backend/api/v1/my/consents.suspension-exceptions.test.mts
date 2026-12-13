import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import { grantConsent } from '@services/user-consents/create'
import { getActiveConsents } from '@services/user-consents/get'
import { ACCOUNT_SUSPENDED } from '@modules/on-error/error-codes'
import { TERMS_OF_SERVICE_VERSION } from '@services/users/create-helpers'

describe('suspended consent exceptions', () => {
  it('allows own consent revocation but blocks a new consent grant', async () => {
    const user = await createTestUser()
    await grantConsent(user.id, 'cookie_analytics', '1.0')
    const request = createRequest()
    await request.authenticateAs(user)
    await suspendUserForTest(user.id)

    await request.delete('/api/v1/my/consents/cookie_analytics').expect(204)
    expect(await getActiveConsents(user.id)).toEqual([])

    const grant = await request
      .post('/api/v1/my/consents')
      .send({ consent_type: 'terms_of_service', version: TERMS_OF_SERVICE_VERSION })
    expect(grant.status).toBe(403)
    expect(grant.body.code).toBe(ACCOUNT_SUSPENDED)
    expect(await getActiveConsents(user.id)).toEqual([])
  })
})
