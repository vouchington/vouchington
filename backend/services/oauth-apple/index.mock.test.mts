import { spyOnLoadedProviderFetch } from '@voucha/test-helpers/provider-http'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { createRandomString } from '@voucha/test-helpers'
import { getOAuthAccountByProviderUserId } from '@services/oauth-accounts'
import {
  createSignedJwt,
  makeAppleJwk,
  makeFetchResponse,
} from '@voucha/test-helpers/services/oauth-apple/fixtures'
import type { fetch as undiciFetch } from 'undici/index.js'

const fetchSpy = vi.hoisted(() => vi.fn<typeof undiciFetch>())
vi.mock<typeof import('undici/index.js')>(import('undici/index.js'), async () => {
  const actual = await vi.importActual<typeof import('undici/index.js')>('undici/index.js')
  return { ...actual, fetch: fetchSpy }
})
const appleClientId = 'test-apple-client'
const nativeAppleClientId = 'ai.voucha.test-native'
const originalAppleClientId = process.env.APPLE_CLIENT_ID
const originalAppleNativeClientIds = process.env.APPLE_NATIVE_CLIENT_IDS
process.env.APPLE_CLIENT_ID = appleClientId
process.env.APPLE_NATIVE_CLIENT_IDS = nativeAppleClientId

let prepareAppleAccount: typeof import('./index.mts').prepareAppleAccount

async function upsertAppleAccount(...args: Parameters<typeof prepareAppleAccount>) {
  return (await prepareAppleAccount(...args)).persist(args[3])
}

describe('apple oauth', () => {
  beforeEach(async () => {
    fetchSpy.mockReset()
    vi.resetModules()
    const service = await import('./index.mts')
    prepareAppleAccount = service.prepareAppleAccount
    return spyOnLoadedProviderFetch(fetchSpy)
  })

  afterAll(() => {
    if (originalAppleClientId === undefined) {
      delete process.env.APPLE_CLIENT_ID
    } else {
      process.env.APPLE_CLIENT_ID = originalAppleClientId
    }
    if (originalAppleNativeClientIds === undefined) {
      delete process.env.APPLE_NATIVE_CLIENT_IDS
    } else {
      process.env.APPLE_NATIVE_CLIENT_IDS = originalAppleNativeClientIds
    }
  })

  describe('functional', () => {
    const appleUserId = `apple-${createRandomString(10)}`
    const email = `tests+${createRandomString(8)}@voucha.ai`

    it('upserts an apple account and validates the nonce claim', async () => {
      const nonce = createRandomString(12)
      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: appleUserId,
          email,
          email_verified: 'true',
          nonce: createHash('sha256').update(nonce).digest('hex'),
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
        jwks => {
          fetchSpy.mockResolvedValueOnce(makeFetchResponse(jwks))
        },
      )

      const account = await upsertAppleAccount(credential, { name: 'Apple Test User' }, nonce)
      expect(account.provider_user_id).toBe(appleUserId)
      expect(account.provider_user_email_address).toBe(email)

      const byId = await getOAuthAccountByProviderUserId('apple', appleUserId)
      expect(byId?.provider_user_id).toBe(appleUserId)
    })

    it('preserves one-time profile data when distinct tokens converge on one subject', async () => {
      const subject = `apple-distinct-tokens-${createRandomString(10)}`
      const subjectEmail = `tests+${createRandomString(8)}@voucha.ai`
      const firstNonce = createRandomString(12)
      const secondNonce = createRandomString(12)
      const issuedAt = Math.floor(Date.now() / 1000)
      const firstCredential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: subject,
          email: subjectEmail,
          email_verified: 'true',
          nonce: createHash('sha256').update(firstNonce).digest('hex'),
          iat: issuedAt - 60,
          exp: issuedAt + 300,
        },
        jwks => {
          fetchSpy.mockResolvedValueOnce(makeFetchResponse(jwks))
        },
      )
      const secondCredential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: subject,
          email: subjectEmail,
          email_verified: 'true',
          nonce: createHash('sha256').update(secondNonce).digest('hex'),
          iat: issuedAt - 60,
          exp: issuedAt + 300,
        },
      )

      const firstAccount = await upsertAppleAccount(
        firstCredential,
        { name: 'Apple Recovery User' },
        firstNonce,
      )
      const secondAccount = await upsertAppleAccount(secondCredential, undefined, secondNonce)
      expect(secondCredential).not.toBe(firstCredential)
      expect(secondAccount).toEqual(firstAccount)
      expect(secondAccount.provider_user_data.name).toBe('Apple Recovery User')
    })

    it('rejects tokens whose nonce does not match', async () => {
      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: 'apple-bad-nonce',
          nonce: createHash('sha256').update('expected').digest('hex'),
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
        jwks => {
          fetchSpy.mockResolvedValueOnce(makeFetchResponse(jwks))
        },
      )

      await expect(upsertAppleAccount(credential, undefined, 'different')).rejects.toThrow(
        'nonce is invalid',
      )
    })

    it('accepts configured native apple audiences', async () => {
      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: nativeAppleClientId,
          sub: 'apple-native-audience',
          email: `native+${createRandomString(8)}@voucha.ai`,
          email_verified: 'true',
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
        jwks => {
          fetchSpy.mockResolvedValueOnce(makeFetchResponse(jwks))
        },
      )

      const account = await upsertAppleAccount(credential)
      expect(account.provider_user_id).toBe('apple-native-audience')
    })

    it('rejects first apple sign-in without a verified email', async () => {
      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: `apple-email-missing-${createRandomString(8)}`,
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
        jwks => {
          fetchSpy.mockResolvedValueOnce(makeFetchResponse(jwks))
        },
      )

      await expect(upsertAppleAccount(credential)).rejects.toThrow('must include a verified email')
    })

    it('allows authenticated apple connect without a repeated email claim', async () => {
      const connectedAppleUserId = `apple-connect-${createRandomString(8)}`
      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: connectedAppleUserId,
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
        jwks => {
          fetchSpy.mockResolvedValueOnce(makeFetchResponse(jwks))
        },
      )

      const account = await upsertAppleAccount(credential, undefined, undefined, {
        requireVerifiedEmail: false,
      })
      expect(account.provider_user_id).toBe(connectedAppleUserId)
      expect(account.provider_user_email_address).toBeNull()
    })

    it('allows existing apple accounts to sign in without a repeated email claim', async () => {
      const existingAppleUserId = `apple-existing-${createRandomString(8)}`
      fetchSpy.mockResolvedValueOnce(makeFetchResponse(makeAppleJwk('apple-kid')))
      await upsertAppleAccount(createCredentialForSubject(existingAppleUserId))

      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: existingAppleUserId,
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
      )

      const account = await upsertAppleAccount(credential)

      expect(account.provider_user_id).toBe(existingAppleUserId)
      expect(account.provider_user_email_address).toContain('@voucha.ai')
    })

    it('maps Apple JWKS timeouts to 502', async () => {
      const credential = createSignedJwt(
        { kid: 'apple-kid', alg: 'RS256' },
        {
          iss: 'https://appleid.apple.com',
          aud: appleClientId,
          sub: 'apple-fetch-failure',
          iat: Math.floor(Date.now() / 1000) - 60,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
        () => {
          fetchSpy.mockRejectedValueOnce(new DOMException('request timed out', 'TimeoutError'))
        },
      )

      await expect(upsertAppleAccount(credential)).rejects.toMatchObject({ status: 502 })
    })
  })
})

function createCredentialForSubject(subject: string, kid = 'apple-kid'): string {
  return createSignedJwt(
    { kid, alg: 'RS256' },
    {
      iss: 'https://appleid.apple.com',
      aud: appleClientId,
      sub: subject,
      email: `${subject}@voucha.ai`,
      email_verified: 'true',
      iat: Math.floor(Date.now() / 1000) - 60,
      exp: Math.floor(Date.now() / 1000) + 300,
    },
  )
}
