import { describe, it, expect } from 'vitest'
import { searchRecentlyViewed, upsertRecentlyViewed } from '@services/recently-viewed'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import { createNativeRequest as createRequest } from '@voucha/test-helpers/native-api-request'
import {
  createTestUser,
  generateTestTotpCode,
  insertTestTotpAuthenticator,
} from '@voucha/test-helpers'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { createEmailAddressLoginToken } from '@services/users/authentication'
import { v7 } from 'uuid'

describe('Email login history with MFA', () => {
  installEmailDomainDnsMock()
  it.each([false, true])(
    'merges only anonymous body-token history after cookie-free MFA (signed in=%s)',
    async signedIn => {
      const user = await createTestUser()
      await insertTestTotpAuthenticator(user.id, v7())
      const emailAddress = user.email_address!
      const { token } = await createEmailAddressLoginToken(emailAddress)
      const source = await createDeviceAndSessionTokens({
        did: v7(),
        uid: signedIn ? (await createTestUser()).id : null,
      })
      const topic = v7()
      await upsertRecentlyViewed('topic', topic, source.sessionToken.payload.sid, null)
      const response = await createRequest()
        .post('/api/v1/auth/email-address/login')
        .send({
          emailAddress,
          token,
          dt: source.deviceToken.token,
          st: source.sessionToken.token,
        })
        .expect(200)
      expect(response.body.mfa_required).toBe(true)
      expect(await searchRecentlyViewed('topic', null, user.id)).toEqual([])
      await createRequest()
        .post('/api/v1/auth/mfa/totp/verification')
        .send({ login_attempt_id: response.body.login_attempt_id, code: generateTestTotpCode() })
        .expect(200)
      expect(await searchRecentlyViewed('topic', null, user.id)).toEqual(signedIn ? [] : [topic])
    },
  )
})
