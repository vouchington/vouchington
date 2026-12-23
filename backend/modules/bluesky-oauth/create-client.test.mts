import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JoseKey, type NodeSavedState, type NodeSavedStateStore } from '@atproto/oauth-client-node'

// createBlueskyOAuthClient's only network-free, synchronously-observable behavior is
// NodeOAuthClient's constructor: it runs validateClientMetadata(clientMetadata, keyset)
// immediately (see @atproto/oauth-client's OAuthClient constructor), which is exactly the check
// that changed when this module switched from token_endpoint_auth_method: 'none' to
// 'private_key_jwt' with an inline jwks. Every other test of this module's collaborators
// (link.mock.test.mts) mocks createBlueskyOAuthClient entirely, because
// the SDK also rejects the worktree's localhost SITEMAP_BASE_URL as a client_id/redirect_uri
// origin — so nothing else exercises real construction against the new metadata shape. This test
// overrides the site origin to a real https value so construction can run for real, proving the
// keyset + private_key_jwt + inline jwks combination getBlueskyClientMetadata() now produces is
// one validateClientMetadata actually accepts.
function inMemoryStateStore(): NodeSavedStateStore {
  const store = new Map<string, NodeSavedState>()
  return {
    get: async key => store.get(key),
    set: async (key, value) => {
      store.set(key, value)
    },
    del: async key => {
      store.delete(key)
    },
  }
}

describe('createBlueskyOAuthClient', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('constructs a real NodeOAuthClient against a real https origin without throwing', async () => {
    vi.stubEnv('SITE_ORIGIN', 'https://example.voucha.ai')
    const { createBlueskyOAuthClient } = await import('./create-client.mts')

    const client = await createBlueskyOAuthClient(inMemoryStateStore())

    expect(client.clientMetadata.token_endpoint_auth_method).toBe('private_key_jwt')
    expect(client.clientMetadata.client_id).toBe('https://example.voucha.ai/client-metadata.json')
  })

  // A rotated-out key stays configured next to its replacement so the authorization server can
  // still verify in-flight assertions. The SDK must neither sign with nor reject the revoked key.
  it('constructs with a revoked key configured next to its replacement and signs only with the replacement', async () => {
    const privateJwk = (kid: string, extra: object = {}) => ({
      ...generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }),
      kid,
      alg: 'ES256',
      ...extra,
    })
    vi.stubEnv('SITE_ORIGIN', 'https://example.voucha.ai')
    vi.stubEnv(
      'VOUCHA_BLUESKY_JWT_PRIVATE_KEYS_B64',
      Buffer.from(
        JSON.stringify([
          privateJwk('old', { revoked: { revoked_at: 1_700_000_000 } }),
          privateJwk('new'),
        ]),
      ).toString('base64'),
    )
    const { createBlueskyOAuthClient } = await import('./create-client.mts')

    const client = await createBlueskyOAuthClient(inMemoryStateStore())

    expect(client.keyset?.find({ usage: 'sign' })?.kid).toBe('new')
    expect([...(client.keyset?.list({ usage: 'sign' }) ?? [])].map(key => key.kid)).toEqual(['new'])
  })

  it('keeps a signed-in session only in the client that completed the sign-in', async () => {
    vi.stubEnv('SITE_ORIGIN', 'https://example.voucha.ai')
    const { createBlueskyOAuthClient } = await import('./create-client.mts')
    const signedIn = await createBlueskyOAuthClient(inMemoryStateStore())
    const did = 'did:plc:ewvi7nxzyoun6zhxrhs64oiz'
    // The SDK stores a completed sign-in through this getter, which it does not expose publicly.
    await signedIn['sessionGetter'].setStored(did, {
      dpopKey: await JoseKey.generate(['ES256']),
      authMethod: { method: 'none' },
      tokenSet: {
        sub: did,
        iss: 'https://pds.example.com',
        aud: 'https://pds.example.com',
        scope: 'atproto',
        access_token: 'access',
        token_type: 'DPoP',
      },
    })
    await expect(signedIn['sessionGetter'].getSession(did, false)).resolves.toMatchObject({
      tokenSet: { access_token: 'access' },
    })

    const next = await createBlueskyOAuthClient(inMemoryStateStore())

    await expect(next.restore(did, false)).rejects.toThrow(/session/i)

    await signedIn['sessionGetter'].delStored(did)
    await expect(signedIn.restore(did, false)).rejects.toThrow(/session/i)
  })

  it('stops reading an oversized discovery response from the server the member named', async () => {
    vi.stubEnv('SITE_ORIGIN', 'https://example.voucha.ai')
    const { apiEgressProxyTransport } = await import('@modules/api-egress-proxy')
    const chunk = new Uint8Array(64 * 1024).fill(0x20)
    const offeredBytes = 64 * 1024 * 1024
    let sentBytes = 0
    const oversized = async () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            if (sentBytes >= offeredBytes) return controller.close()
            sentBytes += chunk.length
            controller.enqueue(chunk)
          },
        }),
        { headers: { 'content-type': 'application/json' } },
      )
    vi.spyOn(apiEgressProxyTransport, 'getRoutedFetch').mockReturnValue(oversized)
    const { createBlueskyOAuthClient } = await import('./create-client.mts')
    const client = await createBlueskyOAuthClient(inMemoryStateStore())

    await expect(client.authorize('https://pds.example.com')).rejects.toThrow('Failed to resolve')

    expect(sentBytes).toBeGreaterThan(0)
    // Discovery reads up to two documents, and each may be cut off only after the limit.
    expect(sentBytes).toBeLessThan(offeredBytes / 8)
  })
})
