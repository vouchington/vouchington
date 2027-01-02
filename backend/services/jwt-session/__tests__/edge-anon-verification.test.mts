import { describe, expect, it, vi } from 'vitest'
import * as jose from 'jose'
import { EDGE_ANON_SESSION_JWT_ISSUER, signDeviceJwt, signSessionJwt } from '@ts-shared/session-jwt'
import { encodeJwkSet as encodeJwkSetForEnv } from '@vouchington/session-jwt'
import { v7 } from 'uuid'
import { logger } from '@ts-shared/utils/logger'
import { verifyDeviceAndSessionTokens } from '../index.mts'

async function generatePrivateJwk(kid: string): Promise<jose.JWK> {
  const { privateKey } = await jose.generateKeyPair('RS512', { extractable: true })
  const jwk = await jose.exportJWK(privateKey)
  return { ...jwk, alg: 'RS512', kid, use: 'sig' }
}

describe('edge-anon verification', () => {
  it('verifyDeviceAndSessionTokens rejects non-anonymous edge-anon sessions when public keys are missing', async () => {
    const did = v7()
    const sid = v7()
    const uid = v7()
    const legacyKey = await generatePrivateJwk('legacy-key')
    vi.stubEnv('VOUCHA_EDGE_ANON_SESSION_JWT_PUBLIC_KEYS_B64', undefined)
    vi.stubEnv('VOUCHA_SESSION_JWT_PUBLIC_KEYS_B64', undefined)
    vi.stubEnv('VOUCHA_SESSION_JWT_PRIVATE_KEYS_B64', encodeJwkSetForEnv([legacyKey]))

    try {
      const deviceToken = await signDeviceJwt(
        { did },
        {
          issuer: EDGE_ANON_SESSION_JWT_ISSUER,
          mode: 'production',
          expiresIn: '30 days',
        },
      )
      const forgedUserSessionToken = await signSessionJwt(
        { did, sid, uid, client: 'web' },
        {
          issuer: EDGE_ANON_SESSION_JWT_ISSUER,
          mode: 'production',
          expiresIn: '2 days',
        },
      )

      await expect(
        verifyDeviceAndSessionTokens({ deviceToken, sessionToken: forgedUserSessionToken }),
      ).resolves.toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('logs once when a deployed process has no key to verify edge-anon sessions with', async () => {
    const legacyKey = await generatePrivateJwk('legacy-key')
    vi.stubEnv('ENVIRONMENT', 'staging')
    vi.stubEnv('VOUCHA_EDGE_ANON_SESSION_JWT_PUBLIC_KEYS_B64', undefined)
    vi.stubEnv('VOUCHA_SESSION_JWT_PUBLIC_KEYS_B64', undefined)
    vi.stubEnv('VOUCHA_SESSION_JWT_PRIVATE_KEYS_B64', encodeJwkSetForEnv([legacyKey]))
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})

    try {
      const options = { issuer: EDGE_ANON_SESSION_JWT_ISSUER, mode: 'production' } as const
      const deviceToken = await signDeviceJwt({ did: v7() }, { ...options, expiresIn: '30 days' })
      const sessionToken = await signSessionJwt(
        { did: v7(), sid: v7(), uid: null },
        { ...options, expiresIn: '2 days' },
      )

      await verifyDeviceAndSessionTokens({ deviceToken, sessionToken })
      await verifyDeviceAndSessionTokens({ deviceToken, sessionToken })

      expect(
        error.mock.calls.filter(([message]) => message.includes('edge-anon session tokens')),
      ).toHaveLength(1)
    } finally {
      error.mockRestore()
      vi.unstubAllEnvs()
    }
  })
})
