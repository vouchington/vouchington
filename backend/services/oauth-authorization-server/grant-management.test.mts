import { decideTestConsent } from '@voucha/test-helpers/services/oauth-authorization-server/consent-decision'
import { randomBytes, createHash } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { seedTestOAuthAccessTokens } from '@voucha/test-helpers/entities/oauth-access-tokens'
import { setTestOAuthClientVerified } from '@voucha/test-helpers/entities/oauth-client-management'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { v7 as uuidv7 } from 'uuid'
import {
  createTestApprovedOAuthAuthorization,
  TEST_OAUTH_RESOURCE,
  TEST_OAUTH_SCOPE,
} from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import {
  beginValidatedOAuthAuthorizationRequest,
  validateOAuthAuthorizationRequest,
  createOAuthBrowserBindingHash,
  exchangeOAuthAuthorizationCode,
  exchangeOAuthRefreshToken,
  listUserOAuthGrants,
  revokeUserOAuthGrant,
} from './index.mts'
import { validateOAuthAccessToken } from './access-tokens.mts'

type TestUser = Awaited<ReturnType<typeof createTestUserDirect>>

async function authorizeAndExchange(user: TestUser) {
  const flow = await createTestApprovedOAuthAuthorization(user)
  const tokens = await exchangeOAuthAuthorizationCode({
    clientId: flow.client.client_id,
    code: flow.code,
    codeVerifier: flow.verifier,
    redirectUri: flow.redirectUri,
  })
  return { flow, tokens }
}

describe('user OAuth grant management', () => {
  let user: TestUser
  let stranger: TestUser

  beforeAll(async () => {
    user = await createTestUserDirect()
    stranger = await createTestUserDirect()
  })

  it('reports no last use after fresh consent', async () => {
    const flow = await createTestApprovedOAuthAuthorization(user)

    const grant = await findGrantForClient(user.id, flow.client.client_id)
    expect(grant.last_used_at).toBeNull()
  })

  it('keeps last use empty when the user consents again before any use', async () => {
    const flow = await createTestApprovedOAuthAuthorization(user)

    await approveExistingClient(user.id, flow.client.client_id, flow.redirectUri)

    const grant = await findGrantForClient(user.id, flow.client.client_id)
    expect(grant.last_used_at).toBeNull()
  })

  it('preserves a real use timestamp when the user consents again', async () => {
    const { flow } = await authorizeAndExchange(user)
    const before = await findGrantForClient(user.id, flow.client.client_id)
    expect(before.last_used_at).not.toBeNull()

    await approveExistingClient(user.id, flow.client.client_id, flow.redirectUri)

    const after = await findGrantForClient(user.id, flow.client.client_id)
    expect(after.last_used_at).toEqual(before.last_used_at)
  })

  it('lists authorized apps with their resource, scopes and latest bearer use', async () => {
    const { flow, tokens } = await authorizeAndExchange(user)
    const before = await listUserOAuthGrants(user.id, { limit: 100 })
    const listed = before.results.find(grant => grant.client.client_id === flow.client.client_id)!
    expect(listed).toMatchObject({
      client: { client_name: flow.client.client_name, verified: false },
      resource: TEST_OAUTH_RESOURCE,
      scopes: ['mcp.user:read', 'mcp.user:write'],
    })

    // The bearer principal names the grant row, so usage attributes to the grant, not the token.
    await expect(validateOAuthAccessToken(tokens.access_token, 'user')).resolves.toMatchObject({
      grant_id: listed.id,
    })
    const after = await listUserOAuthGrants(user.id, { limit: 100 })
    const used = after.results.find(grant => grant.id === listed.id)!
    if (!listed.last_used_at || !used.last_used_at) {
      throw new Error('Token exchange and bearer validation must record OAuth grant use')
    }
    expect(used.last_used_at.getTime()).toBeGreaterThanOrEqual(listed.last_used_at.getTime())
    const foreign = await listUserOAuthGrants(stranger.id, { limit: 100 })
    expect(foreign.results.map(grant => grant.id)).not.toContain(listed.id)
  })

  it('marks a grant whose client staff verified', async () => {
    const { flow } = await authorizeAndExchange(user)
    const page = await listUserOAuthGrants(user.id, { limit: 100 })
    const grant = page.results.find(
      candidate => candidate.client.client_id === flow.client.client_id,
    )!
    await setTestOAuthClientVerified(grant.client.id, stranger.id)

    const verified = await listUserOAuthGrants(user.id, { limit: 100 })
    expect(verified.results.find(candidate => candidate.id === grant.id)?.client.verified).toBe(
      true,
    )
  })

  it('pages grants newest first', async () => {
    const pager = await createTestUserDirect()
    await authorizeAndExchange(pager)
    await authorizeAndExchange(pager)

    const page = await listUserOAuthGrants(pager.id, { limit: 1 })
    expect(page.hasNextPage).toBe(true)
    const next = await listUserOAuthGrants(pager.id, { limit: 1, afterId: page.results[0]!.id })
    expect(next.hasNextPage).toBe(false)
    expect(next.results[0]!.id.localeCompare(page.results[0]!.id)).toBeLessThan(0)
  })

  it('revokes a grant so its bearer and refresh tokens stop working', async () => {
    const { flow, tokens } = await authorizeAndExchange(user)
    const page = await listUserOAuthGrants(user.id, { limit: 100 })
    const grant = page.results.find(
      candidate => candidate.client.client_id === flow.client.client_id,
    )!

    await expect(revokeUserOAuthGrant(stranger.id, grant.id)).resolves.toBe(false)
    await expect(revokeUserOAuthGrant(user.id, grant.id)).resolves.toBe(true)
    await expect(revokeUserOAuthGrant(user.id, grant.id)).resolves.toBe(false)
    await expect(validateOAuthAccessToken(tokens.access_token, 'user')).resolves.toBeNull()
    await expect(
      exchangeOAuthRefreshToken({
        clientId: flow.client.client_id,
        refreshToken: tokens.refresh_token,
      }),
    ).rejects.toMatchObject({ code: 'invalid_grant' })
    const remaining = await listUserOAuthGrants(user.id, { limit: 100 })
    expect(remaining.results.map(candidate => candidate.id)).not.toContain(grant.id)
  })

  it('picks the latest non-null access token last_used_at across multiple tokens per grant', async () => {
    const multiTokenUser = await createTestUserDirect()
    const usedFlow = await createTestApprovedOAuthAuthorization(multiTokenUser)
    const usedGrant = await findGrantForClient(multiTokenUser.id, usedFlow.client.client_id)
    const unusedFlow = await createTestApprovedOAuthAuthorization(multiTokenUser)
    const unusedGrant = await findGrantForClient(multiTokenUser.id, unusedFlow.client.client_id)

    const olderUsedAt = new Date('2025-01-01T00:00:00.000Z')
    const newestUsedAt = new Date('2025-01-02T12:34:56.000Z')
    await seedTestOAuthAccessTokens([
      { grantId: usedGrant.id, resource: TEST_OAUTH_RESOURCE, lastUsedAt: olderUsedAt },
      { grantId: usedGrant.id, resource: TEST_OAUTH_RESOURCE, lastUsedAt: newestUsedAt },
      { grantId: usedGrant.id, resource: TEST_OAUTH_RESOURCE, lastUsedAt: null },
      { grantId: unusedGrant.id, resource: TEST_OAUTH_RESOURCE, lastUsedAt: null },
    ])

    const listed = await listUserOAuthGrants(multiTokenUser.id, { limit: 100 })
    expect(listed.results.find(grant => grant.id === usedGrant.id)?.last_used_at).toEqual(
      newestUsedAt,
    )
    expect(listed.results.find(grant => grant.id === unusedGrant.id)?.last_used_at).toBeNull()
  })
})

async function findGrantForClient(userId: string, clientId: string) {
  const page = await listUserOAuthGrants(userId, { limit: 100 })
  const grant = page.results.find(candidate => candidate.client.client_id === clientId)
  if (!grant) throw new Error('OAuth grant was not listed')
  return grant
}

async function approveExistingClient(userId: string, clientId: string, redirectUri: string) {
  const verifier = randomBytes(32).toString('base64url')
  const deviceId = uuidv7()
  const sessionId = uuidv7()
  const parameters = {
    clientId,
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    codeChallengeMethod: 'S256',
    deviceId,
    redirectUri,
    resource: TEST_OAUTH_RESOURCE,
    responseType: 'code',
    scope: TEST_OAUTH_SCOPE,
    sessionId,
    state: randomBytes(16).toString('base64url'),
    userId,
  }
  const validated = await validateOAuthAuthorizationRequest(parameters)
  const request = await beginValidatedOAuthAuthorizationRequest(parameters, validated)
  await decideTestConsent(
    userId,
    request.request_id,
    'approve',
    createOAuthBrowserBindingHash(deviceId, sessionId),
  )
}
