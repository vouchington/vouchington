import { decideTestConsent } from '@voucha/test-helpers/services/oauth-authorization-server/consent-decision'
import { OAuthProtocolError } from '@vouchington/oauth-server'
import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { v7 as uuidv7 } from 'uuid'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { expireTestClientIdMetadataClient } from '@voucha/test-helpers/data-stores/psql/oauth-client-metadata'
import { resolveClientIdMetadataDocument } from './client-id-metadata-document.mts'
import {
  beginValidatedOAuthAuthorizationRequest,
  createOAuthBrowserBindingHash,
  exchangeOAuthAuthorizationCode,
  getOAuthAuthorizationErrorRedirect,
  getOAuthClient,
  getOAuthAuthorizationRequestForUser,
  getOAuthResourceUrl,
  listUserOAuthGrants,
  validateOAuthAuthorizationRequest,
} from './index.mts'

type ClientIdMetadataDependencies = Required<
  NonNullable<Parameters<typeof resolveClientIdMetadataDocument>[1]>
>

function randomMetadataUrl(): string {
  return `https://client.example/${randomBytes(12).toString('hex')}/metadata.json`
}

function metadataDocument(clientId: string, overrides: Record<string, unknown> = {}) {
  return {
    client_id: clientId,
    client_name: 'Metadata client',
    grant_types: ['authorization_code', 'refresh_token'],
    redirect_uris: ['https://app.example:443/oauth/callback'],
    response_types: ['code'],
    scope: 'mcp.user:read',
    token_endpoint_auth_method: 'none',
    ...overrides,
  }
}

function responseFor(
  clientId: string,
  headers: Record<string, string> = {},
  overrides: Record<string, unknown> = {},
): Awaited<ReturnType<ClientIdMetadataDependencies['safeFetch']>> {
  return new Response(JSON.stringify(metadataDocument(clientId, overrides)), {
    headers: { 'content-type': 'application/json', ...headers },
  }) as unknown as Awaited<ReturnType<ClientIdMetadataDependencies['safeFetch']>>
}

describe('Client ID Metadata Document OAuth flow', () => {
  it('persists exact strings and reuses a fresh cache', async () => {
    const clientId = randomMetadataUrl().replace('https:', 'HTTPS:')
    const safeFetch = vi.fn<ClientIdMetadataDependencies['safeFetch']>(async (_url, options) => {
      expect(options).toMatchObject({ allowedProtocols: ['https:'], maxRedirects: 0 })
      return responseFor(clientId, { 'cache-control': 'max-age=600' })
    })
    const first = await resolveClientIdMetadataDocument(clientId, { safeFetch })
    const second = await resolveClientIdMetadataDocument(clientId, { safeFetch })
    expect(first).toMatchObject({
      client_id: clientId,
      metadata_url: clientId,
      client_name: 'Metadata client',
      client_type: 'public',
      token_endpoint_auth_method: 'none',
      redirect_uris: ['https://app.example:443/oauth/callback'],
      scopes: ['mcp.user:read'],
    })
    expect(second?.id).toBe(first?.id)
    expect(safeFetch).toHaveBeenCalledOnce()
  })

  it('completes consent and token exchange with S256 PKCE', async () => {
    const user = await createTestUserDirect()
    const clientId = randomMetadataUrl()
    const redirectUri = 'https://app.example:443/oauth/callback'
    const verifier = randomBytes(32).toString('base64url')
    const deviceId = uuidv7()
    const sessionId = uuidv7()
    const parameters = {
      clientId,
      codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
      codeChallengeMethod: 'S256',
      deviceId,
      redirectUri,
      resource: getOAuthResourceUrl('user'),
      responseType: 'code',
      scope: 'cards:read',
      sessionId,
      state: randomBytes(12).toString('base64url'),
      userId: user.id,
    }
    await resolveClientIdMetadataDocument(clientId, {
      safeFetch: async () => responseFor(clientId, { 'cache-control': 'max-age=600' }),
    })
    const validated = await validateOAuthAuthorizationRequest(parameters)
    const pending = await beginValidatedOAuthAuthorizationRequest(parameters, validated)
    const bindingHash = createOAuthBrowserBindingHash(deviceId, sessionId)
    await expect(
      getOAuthAuthorizationRequestForUser(user.id, pending.request_id, bindingHash),
    ).resolves.toMatchObject({
      client_hostname: 'client.example',
      client_is_unverified: false,
      client_name: 'client.example',
    })
    const decision = await decideTestConsent(user.id, pending.request_id, 'approve', bindingHash)
    const code = new URL(decision.redirect_uri).searchParams.get('code')
    if (!code) throw new Error('authorization code was not returned')
    await expect(
      exchangeOAuthAuthorizationCode({
        clientId,
        code,
        codeVerifier: verifier,
        redirectUri,
      }),
    ).resolves.toMatchObject({ scope: 'cards:read', token_type: 'Bearer' })
    const grants = await listUserOAuthGrants(user.id, { limit: 100 })
    expect(grants.results.find(grant => grant.client.client_id === clientId)?.client).toMatchObject(
      {
        client_name: 'client.example',
      },
    )
  })

  it('refuses consent after refreshed metadata removes a pending scope', async () => {
    const user = await createTestUserDirect()
    const clientId = randomMetadataUrl()
    const deviceId = uuidv7()
    const sessionId = uuidv7()
    const parameters = {
      clientId,
      codeChallenge: createHash('sha256').update(randomBytes(32)).digest('base64url'),
      codeChallengeMethod: 'S256',
      deviceId,
      redirectUri: 'https://app.example:443/oauth/callback',
      resource: getOAuthResourceUrl('user'),
      responseType: 'code',
      scope: 'mcp.user:read mcp.user:write',
      sessionId,
      state: randomBytes(12).toString('base64url'),
      userId: user.id,
    }
    await resolveClientIdMetadataDocument(clientId, {
      safeFetch: async () =>
        responseFor(
          clientId,
          { 'cache-control': 'max-age=600' },
          { scope: 'mcp.user:read mcp.user:write' },
        ),
    })
    const validated = await validateOAuthAuthorizationRequest(parameters)
    const pending = await beginValidatedOAuthAuthorizationRequest(parameters, validated)
    await expireTestClientIdMetadataClient(clientId)
    await resolveClientIdMetadataDocument(clientId, {
      safeFetch: async () => responseFor(clientId, {}, { scope: 'mcp.user:read' }),
    })

    await expect(
      decideTestConsent(
        user.id,
        pending.request_id,
        'approve',
        createOAuthBrowserBindingHash(deviceId, sessionId),
      ),
    ).rejects.toMatchObject({ code: 'access_denied' })
  })

  it('begins an already validated request from the stored client without refreshing it', async () => {
    const user = await createTestUserDirect()
    const clientId = randomMetadataUrl()
    const verifier = randomBytes(32).toString('base64url')
    const parameters = {
      clientId,
      codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
      codeChallengeMethod: 'S256',
      redirectUri: 'https://app.example:443/oauth/callback',
      resource: getOAuthResourceUrl('user'),
      responseType: 'code',
      scope: 'mcp.user:read',
      state: randomBytes(12).toString('base64url'),
    }
    await resolveClientIdMetadataDocument(clientId, {
      safeFetch: async () => responseFor(clientId, { 'cache-control': 'max-age=600' }),
    })
    const validated = await validateOAuthAuthorizationRequest(parameters)
    await expireTestClientIdMetadataClient(clientId)

    await expect(
      beginValidatedOAuthAuthorizationRequest(
        { deviceId: uuidv7(), sessionId: uuidv7(), userId: user.id },
        validated,
      ),
    ).resolves.toEqual({ request_id: expect.any(String) })

    const stored = await getOAuthClient(clientId)
    expect(stored?.metadata_refresh_generation).toBe(validated.client.metadata_refresh_generation)
    expect(stored?.metadata_refreshed_at).toEqual(validated.client.metadata_refreshed_at)
  })

  it('keeps errors local even for a cached external document client', async () => {
    const clientId = randomMetadataUrl()
    const redirectUri = 'https://app.example:443/oauth/callback'
    const input = {
      clientId,
      redirectUri,
      state: 'opaque-state',
      error: new OAuthProtocolError('unsupported_response_type', 'response_type must be code'),
    }
    await expect(
      getOAuthAuthorizationErrorRedirect(input, await getOAuthClient(clientId)),
    ).resolves.toBeNull()
    await resolveClientIdMetadataDocument(clientId, {
      safeFetch: async () => responseFor(clientId, { 'cache-control': 'max-age=600' }),
    })
    await expect(
      getOAuthAuthorizationErrorRedirect(input, await getOAuthClient(clientId)),
    ).resolves.toBeNull()
    await expect(
      getOAuthAuthorizationErrorRedirect(
        {
          ...input,
          redirectUri: 'https://attacker.example/callback',
        },
        await getOAuthClient(clientId),
      ),
    ).resolves.toBeNull()
  })

  it('keeps authorization errors local when cached metadata has expired', async () => {
    const clientId = randomMetadataUrl()
    const verifier = randomBytes(32).toString('base64url')
    await resolveClientIdMetadataDocument(clientId, {
      safeFetch: async () => responseFor(clientId, { 'cache-control': 'max-age=600' }),
    })
    await expect(
      validateOAuthAuthorizationRequest({
        clientId,
        codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
        codeChallengeMethod: 'S256',
        redirectUri: 'https://app.example/oauth/callback',
        resource: getOAuthResourceUrl('user'),
        responseType: 'code',
        scope: 'mcp.user:read',
        state: 'opaque-state',
      }),
    ).rejects.toMatchObject({
      code: 'invalid_request',
      message: 'redirect_uri is not registered for this client',
    })
    await expireTestClientIdMetadataClient(clientId)
    const redirectInput = {
      clientId,
      redirectUri: 'https://app.example:443/oauth/callback',
      state: 'opaque-state',
      error: new OAuthProtocolError('invalid_scope', 'scope rejected'),
    }
    await expect(
      getOAuthAuthorizationErrorRedirect(redirectInput, await getOAuthClient(clientId)),
    ).resolves.toBeNull()
  })
})
