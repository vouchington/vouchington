import { spyOnLoadedProviderFetch } from '@voucha/test-helpers/provider-http'
import { consumeTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import { createHash } from 'node:crypto'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTestProviderReAuthCredential,
  createTestProviderReAuthIdentity,
} from '@voucha/test-helpers/entities/oauth-reauth'
import { getTestOAuthAccountRaw } from '@voucha/test-helpers/entities/oauth-account-raw'
import {
  connectTestOAuthAccount,
  insertTestOAuthAccount,
  suspendTestUser,
  unsuspendTestUser,
} from '@voucha/test-helpers'
import { disconnectOAuthAccount } from '../../my/oauth-account.mts'
import type { fetch as undiciFetch } from 'undici/index.js'
import {
  createSignedJwt,
  makeAppleJwk,
  makeFetchResponse,
} from '@voucha/test-helpers/services/oauth-apple/fixtures'

const clientId = 'synthetic-reauth-client'
const now = Date.now()
vi.stubEnv('APPLE_CLIENT_ID', clientId)
vi.stubEnv('GOOGLE_CLIENT_ID', clientId)
vi.resetModules()
const fetchSpy = vi.hoisted(() => vi.fn<typeof undiciFetch>())
vi.mock<typeof import('undici/index.js')>(import('undici/index.js'), async () => {
  const actual = await vi.importActual<typeof import('undici/index.js')>('undici/index.js')
  return { ...actual, fetch: fetchSpy }
})
const { beginSdkProviderReAuth, completeSdkProviderReAuth } =
  await import('../provider-reauth-sdk.mts')
const { readProviderReAuthChallenge } = await import('../provider-reauth-challenge.mts')

describe('provider assertion reauthentication', () => {
  beforeEach(() => spyOnLoadedProviderFetch(fetchSpy))
  beforeEach(() => {
    fetchSpy.mockResolvedValue(makeFetchResponse(makeAppleJwk('reauth-key')))
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    vi.doUnmock('undici/index.js')
  })

  describe.each(['google', 'apple'] as const)('%s linked-provider reauthentication', provider => {
    it('verifies a fresh signed nonce and exact subject once, without changing provider data', async () => {
      const identity = await createTestProviderReAuthIdentity(provider)
      const started = await beginSdkProviderReAuth(identity.userId, identity)
      const context = await readProviderReAuthChallenge({ ...identity, flowId: started.flow_id })
      const previous = await getTestOAuthAccountRaw(provider, context.providerUserId)
      const nonce =
        provider === 'apple'
          ? createHash('sha256').update(started.nonce).digest('hex')
          : started.nonce
      const credential = createTestProviderReAuthCredential(
        provider,
        context.providerUserId,
        nonce,
        clientId,
        now,
      )
      const request = { ...identity, flowId: started.flow_id, credential }
      const results = await Promise.allSettled([
        completeSdkProviderReAuth(identity.userId, request),
        completeSdkProviderReAuth(identity.userId, request),
      ])
      const accepted = results.filter(result => result.status === 'fulfilled')
      expect(accepted).toHaveLength(1)
      expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
      const token = accepted[0].value
      await expect(
        consumeTestAccountChangeProof(
          identity.userId,
          { sid: identity.sessionId, did: identity.deviceId },
          token,
        ),
      ).resolves.toBe(true)
      await expect(
        consumeTestAccountChangeProof(
          identity.userId,
          { sid: identity.sessionId, did: identity.deviceId },
          token,
        ),
      ).resolves.toBe(false)
      await expect(getTestOAuthAccountRaw(provider, context.providerUserId)).resolves.toEqual(
        previous,
      )
    })

    it('lets a suspended member confirm, so they can delete their account', async () => {
      const identity = await createTestProviderReAuthIdentity(provider)
      await suspendTestUser(identity.userId)
      let token: string
      try {
        const started = await beginSdkProviderReAuth(identity.userId, identity)
        const context = await readProviderReAuthChallenge({ ...identity, flowId: started.flow_id })
        const nonce =
          provider === 'apple'
            ? createHash('sha256').update(started.nonce).digest('hex')
            : started.nonce
        const credential = createTestProviderReAuthCredential(
          provider,
          context.providerUserId,
          nonce,
          clientId,
          now,
        )
        token = await completeSdkProviderReAuth(identity.userId, {
          ...identity,
          flowId: started.flow_id,
          credential,
        })
      } finally {
        await unsuspendTestUser(identity.userId)
      }
      await expect(
        consumeTestAccountChangeProof(
          identity.userId,
          { sid: identity.sessionId, did: identity.deviceId },
          token,
        ),
      ).resolves.toBe(true)
    })

    it.each([undefined, null, 'invalid-expiry', 0, Math.floor(now / 1000)])(
      'rejects a valid signed nonce assertion with invalid lifetime %s',
      async exp => {
        const identity = await createTestProviderReAuthIdentity(provider)
        const started = await beginSdkProviderReAuth(identity.userId, identity)
        const context = await readProviderReAuthChallenge({ ...identity, flowId: started.flow_id })
        const nonce =
          provider === 'apple'
            ? createHash('sha256').update(started.nonce).digest('hex')
            : started.nonce
        const credential = createSignedJwt(
          { kid: 'reauth-key', alg: 'RS256' },
          {
            iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com',
            aud: clientId,
            sub: context.providerUserId,
            nonce,
            iat: Math.floor(now / 1000) - 1,
            exp,
          },
        )
        await expect(
          completeSdkProviderReAuth(identity.userId, {
            ...identity,
            flowId: started.flow_id,
            credential,
          }),
        ).rejects.toMatchObject({ status: 401 })
        // Malformed provider proof never consumes the outstanding nonce or mutates its account.
        await expect(
          readProviderReAuthChallenge({ ...identity, flowId: started.flow_id }),
        ).resolves.toEqual(context)
      },
    )

    it('rejects a signed assertion with another audience alongside this application', async () => {
      const identity = await createTestProviderReAuthIdentity(provider)
      const started = await beginSdkProviderReAuth(identity.userId, identity)
      const context = await readProviderReAuthChallenge({ ...identity, flowId: started.flow_id })
      const nonce =
        provider === 'apple'
          ? createHash('sha256').update(started.nonce).digest('hex')
          : started.nonce
      const credential = createSignedJwt(
        { kid: 'reauth-key', alg: 'RS256' },
        {
          iss: provider === 'apple' ? 'https://appleid.apple.com' : 'https://accounts.google.com',
          aud: [clientId, 'other-application'],
          sub: context.providerUserId,
          nonce,
          iat: Math.floor(Date.now() / 1000) - 1,
          exp: Math.floor(Date.now() / 1000) + 300,
        },
      )
      await expect(
        completeSdkProviderReAuth(identity.userId, {
          ...identity,
          flowId: started.flow_id,
          credential,
        }),
      ).rejects.toMatchObject({ status: 401 })
      await expect(
        readProviderReAuthChallenge({ ...identity, flowId: started.flow_id }),
      ).resolves.toEqual(context)
    })

    it('rejects a once-linked subject replaced before fresh proof completion', async () => {
      const identity = await createTestProviderReAuthIdentity(provider)
      const started = await beginSdkProviderReAuth(identity.userId, identity)
      const context = await readProviderReAuthChallenge({ ...identity, flowId: started.flow_id })
      const nonce =
        provider === 'apple'
          ? createHash('sha256').update(started.nonce).digest('hex')
          : started.nonce
      const credential = createTestProviderReAuthCredential(
        provider,
        context.providerUserId,
        nonce,
        clientId,
        now,
      )

      await disconnectOAuthAccount(identity.userId, provider)
      const replacementSubject = `replacement-${identity.flowId}`
      await insertTestOAuthAccount(provider, replacementSubject)
      await connectTestOAuthAccount(provider, identity.userId, replacementSubject)

      await expect(
        completeSdkProviderReAuth(identity.userId, {
          ...identity,
          flowId: started.flow_id,
          credential,
        }),
      ).rejects.toMatchObject({ status: 403 })
      // The refused grant rolled back, so it did not use up the challenge.
      await expect(
        readProviderReAuthChallenge({ ...identity, flowId: started.flow_id }),
      ).resolves.toEqual(context)
    })

    it.each(['nonce', 'subject'] as const)(
      'rejects a signed assertion with a wrong %s',
      async mismatch => {
        const identity = await createTestProviderReAuthIdentity(provider)
        const started = await beginSdkProviderReAuth(identity.userId, identity)
        const context = await readProviderReAuthChallenge({ ...identity, flowId: started.flow_id })
        const nonce =
          provider === 'apple'
            ? createHash('sha256').update(started.nonce).digest('hex')
            : started.nonce
        const credential = createTestProviderReAuthCredential(
          provider,
          mismatch === 'subject' ? 'another-linked-user' : context.providerUserId,
          mismatch === 'nonce' ? 'cached-assertion-nonce' : nonce,
          clientId,
          now,
        )
        await expect(
          completeSdkProviderReAuth(identity.userId, {
            ...identity,
            flowId: started.flow_id,
            credential,
          }),
        ).rejects.toMatchObject({ status: mismatch === 'nonce' ? 401 : 403 })
      },
    )
  })
})
