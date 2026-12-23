import { beforeEach, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { useRouteRateLimitConfigSnapshot } from '@voucha/test-helpers/api/route-rate-limit-config-snapshot'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestAccountChangeProof } from '@voucha/test-helpers/account-change'
import { expireTestAccountChangeProof } from '@voucha/test-helpers/re-authentication'
import { suspendUserForTest } from '@voucha/test-helpers/entities/suspend-user-for-test'
import { beginTestOAuthConsent } from '@voucha/test-helpers/api/oauth-consent'
import { routeRateLimitConfig } from '@services/route-rate-limits/config'
import { ACCOUNT_SUSPENDED, MFA_REAUTH_REQUIRED } from '@modules/on-error/error-codes'

async function memberAtConsent() {
  const member = await createTestUserDirect()
  const request = createRequest()
  await request.authenticateAs(member)
  const consent = await beginTestOAuthConsent(request)
  const proof = () => createTestAccountChangeProof(member.id, request)
  const connectedApps = async () =>
    (await request.get('/api/v1/my/oauth-grants').expect(200)).body.results
  return { member, request, proof, connectedApps, ...consent }
}

describe('fresh authentication for connecting an OAuth app', () => {
  useRouteRateLimitConfigSnapshot()

  beforeEach(() => {
    overrideDynamicConfigFieldsForTest(routeRateLimitConfig, { enabled: false })
  })

  it('refuses to connect an app from a session alone and keeps the request open', async () => {
    const { decide, connectedApps, request, route } = await memberAtConsent()

    const response = await decide('approve').expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await connectedApps()).toEqual([])
    await request.get(route).expect(200)
  })

  it('refuses a proof confirmed in another session', async () => {
    const { member, decide, connectedApps } = await memberAtConsent()
    const other = createRequest()
    await other.authenticateAs(member)

    const response = await decide(
      'approve',
      await createTestAccountChangeProof(member.id, other),
    ).expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await connectedApps()).toEqual([])
  })

  it('refuses an expired proof', async () => {
    const { request, proof, decide, connectedApps } = await memberAtConsent()
    const token = await proof()
    await expireTestAccountChangeProof(request.sid)

    const response = await decide('approve', token).expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await connectedApps()).toEqual([])
  })

  it('connects the app once per confirmation without putting the proof in the redirect', async () => {
    const { request, proof, decide, connectedApps } = await memberAtConsent()
    const token = await proof()

    const approval = await decide('approve', token).expect(200)

    expect(new URL(approval.body.redirect_uri).searchParams.get('code')).toMatch(/^voucha_code_/)
    expect(approval.body.redirect_uri).not.toContain(token)
    expect(await connectedApps()).toHaveLength(1)

    const next = await beginTestOAuthConsent(request)
    const replay = await next.decide('approve', token).expect(403)

    expect(replay.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await connectedApps()).toHaveLength(1)
  })

  it('refuses a wider request from an already connected app without a new proof', async () => {
    const { request, proof, decide, clientId, connectedApps } = await memberAtConsent()
    await decide('approve', await proof()).expect(200)

    const wider = await beginTestOAuthConsent(request, {
      clientId,
      scope: 'mcp.user:read mcp.user:write',
    })
    const response = await wider.decide('approve').expect(403)

    expect(response.body.code).toBe(MFA_REAUTH_REQUIRED)
    expect(await connectedApps()).toMatchObject([{ scopes: ['mcp.user:read'] }])
  })

  it('denies an app from a session alone', async () => {
    const { decide } = await memberAtConsent()

    const denial = await decide('deny').expect(200)

    expect(new URL(denial.body.redirect_uri).searchParams.get('error')).toBe('access_denied')
  })

  it('refuses a suspended member even with a proof', async () => {
    const { member, proof, decide } = await memberAtConsent()
    const token = await proof()
    await suspendUserForTest(member.id)

    const response = await decide('approve', token).expect(403)

    expect(response.body.code).toBe(ACCOUNT_SUSPENDED)
  })
})
