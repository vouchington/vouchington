import { describe, it, expect } from 'vitest'
import { v7 } from 'uuid'
import { cacheValkeyClient } from '@data-stores/valkey/clients'
import { searchRecentlyViewed, upsertRecentlyViewed } from '@services/recently-viewed'
import { createDeviceAndSessionTokens } from '@services/jwt-session'
import { createEmailAddressLoginToken } from '@services/users/authentication'
import { createTestUser } from '@voucha/test-helpers'
import { installEmailDomainDnsMock } from '@voucha/test-helpers/email-domain-dns'
import { createNativeRequest } from '@voucha/test-helpers/native-api-request'

describe('Email login during a history transfer failure', () => {
  installEmailDomainDnsMock()

  it('preserves authentication and the source when both transfer attempts fail', async () => {
    const user = await createTestUser()
    const emailAddress = user.email_address!
    const { token } = await createEmailAddressLoginToken(emailAddress)
    const sid = v7()
    const { deviceToken, sessionToken } = await createDeviceAndSessionTokens({ did: v7(), sid })
    const topic = v7()
    await upsertRecentlyViewed('topic', topic, sid, null)
    const marker = `recently-viewed:transfer:${sid}`
    try {
      // A sorted set in place of the marker hash makes HGET fail before any transfer.
      await cacheValkeyClient.zadd(marker, { invalid: 1 })
      const login = await createNativeRequest()
        .post('/api/v1/auth/email-address/login')
        .send({ emailAddress, token, dt: deviceToken.token, st: sessionToken.token })
        .expect(200)
      expect(login.body.st.payload.uid).toBe(user.id)
      expect(await searchRecentlyViewed('topic', sid, null)).toEqual([topic])
      expect(await searchRecentlyViewed('topic', null, user.id)).toEqual([])
    } finally {
      await cacheValkeyClient.unlink([marker, `recently-viewed:session:topic:${sid}`])
    }
  })
})
