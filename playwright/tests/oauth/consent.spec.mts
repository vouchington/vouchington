import { navigateTo, waitForBelowFoldHydration, reloadPage } from '../../helpers/hydration.mts'
import { createHash, randomBytes } from 'node:crypto'
import { AUTH_STATE } from '../../helpers/auth-state.mts'
import { randomSuffix, requireTestValue } from '@vouchington/playwright'
import { withCleanUser } from '../../helpers/auth.mts'
import { confirmAccountChange } from '../../helpers/account-confirmation.mts'
import { insertTestTotpAuthenticator } from '../../../backend/test-helpers/entities/totp.mts'
import { expect, test } from '../../helpers/test.mts'

const USER_MCP_RESOURCE_METADATA_PATH = '/.well-known/oauth-protected-resource/api/v1/mcp'
const SCOPES =
  'mcp.user:read financial-profile:read financial-profile:write spending:read spending:write households:read households:write entity-relations:read entity-relations:write post-relations.owned-private:write'

test.describe('OAuth consent', () => {
  test.use({ storageState: AUTH_STATE })

  test('reviews and approves a registered client request', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const redirectUri = `https://oauth-client.example/callback/${randomBytes(8).toString('hex')}`
    const registrationContext = await playwright.request.newContext({
      baseURL,
      ignoreHTTPSErrors: true,
    })
    const registration = await registrationContext.post('/register', {
      data: {
        client_name: `Playwright OAuth client ${randomBytes(6).toString('hex')}`,
        redirect_uris: [redirectUri],
        scope: SCOPES,
      },
    })
    const registrationBody = await registration.text()
    expect(registration.status(), registrationBody).toBe(201)
    const client = JSON.parse(registrationBody) as { client_id: string; client_name: string }
    const resource = await discoverUserMcpResource(registrationContext)
    await registrationContext.dispose()
    const verifier = randomBytes(32).toString('base64url')
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    const state = randomBytes(16).toString('base64url')
    const authorize = new URLSearchParams({
      client_id: client.client_id,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      redirect_uri: redirectUri,
      resource,
      response_type: 'code',
      scope: SCOPES,
      state,
    })

    await page.route(`${redirectUri}*`, route =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<main>OAuth callback</main>' }),
    )
    // Approving needs a fresh confirmation, so a throwaway member with a known factor signs in.
    const user = await withCleanUser(page)
    await insertTestTotpAuthenticator(user.id, randomSuffix())
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth authorization URL (/authorize?...) is the deep-link entry point under test
    await navigateTo(page, `/authorize?${authorize.toString()}`)

    await expect(page).toHaveURL(/\/oauth\/consent\?request_id=/)
    const requestId = requireTestValue(
      new URL(page.url()).searchParams.get('request_id'),
      'OAuth authorize redirect must include request_id',
    )
    await expect(page).toHaveURL(`/oauth/consent?request_id=${requestId}`)
    await reloadPage(page)
    await page.waitForLoadState('load')
    await waitForBelowFoldHydration(page)
    await expect(page).toHaveURL(`/oauth/consent?request_id=${requestId}`)
    await expect(page.getByTestId('oauth-consent-card')).toBeVisible()
    await expect(page.getByTestId('oauth-consent-title')).toContainText(client.client_name)
    await expect(page.getByTestId('oauth-consent-client-hostname')).toHaveText(
      new URL(redirectUri).hostname,
    )
    await expect(page.getByTestId('oauth-consent-unverified')).toBeVisible()
    await expect(page.getByTestId('oauth-consent-resource')).toHaveText(resource)
    await expect(page.getByTestId('oauth-consent-scopes')).toContainText('entity-relations:read')
    await expect(page.getByTestId('oauth-consent-scopes')).toContainText('entity-relations:write')
    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toContainText(
      'post-relations.owned-private:write',
    )
    await expect(page.getByTestId('oauth-consent-private-post-relations-permission')).toContainText(
      'Allow this credential to add relations and tags to your own private posts.',
    )

    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toContainText(
      'financial-profile:read',
    )
    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toContainText('spending:write')
    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toContainText(
      'households:read',
    )
    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toContainText(
      'See your households and their members',
    )
    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toContainText('credit score')
    await expect(page.getByTestId('oauth-consent-scopes')).toContainText(
      'excluding financial profile',
    )

    const decisionResponse = page.waitForResponse(
      response =>
        response.url().includes('/api/v1/oauth/authorization-requests/') &&
        response.url().endsWith('/decisions') &&
        response.status() === 200,
    )
    await page.getByTestId('oauth-consent-approve').click()
    await confirmAccountChange(page, user.id)
    const decision = await decisionResponse
    expect(decision.request().postDataJSON()).toHaveProperty('re_auth_token')
    await expect(page).toHaveURL(new RegExp(`^${RegExp.escape(redirectUri)}\\?`))
    const callback = new URL(page.url())
    expect(callback.searchParams.get('code')).toMatch(/^voucha_code_/)
    expect(callback.searchParams.get('state')).toBe(state)
  })

  test('denies a registered client request without issuing a code', async ({
    page,
    playwright,
    baseURL,
  }) => {
    const redirectUri = `https://oauth-client.example/callback/${randomBytes(8).toString('hex')}`
    const registrationContext = await playwright.request.newContext({
      baseURL,
      ignoreHTTPSErrors: true,
    })
    const registration = await registrationContext.post('/register', {
      data: {
        client_name: `Playwright denied OAuth client ${randomBytes(6).toString('hex')}`,
        redirect_uris: [redirectUri],
        scope: 'mcp.user:read',
      },
    })
    const registrationBody = await registration.text()
    expect(registration.status(), registrationBody).toBe(201)
    const client = JSON.parse(registrationBody) as { client_id: string }
    const resource = await discoverUserMcpResource(registrationContext)
    await registrationContext.dispose()
    const verifier = randomBytes(32).toString('base64url')
    const state = randomBytes(16).toString('base64url')
    const authorize = new URLSearchParams({
      client_id: client.client_id,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      redirect_uri: redirectUri,
      resource,
      response_type: 'code',
      scope: 'mcp.user:read',
      state,
    })

    await page.route(`${redirectUri}*`, route =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<main>OAuth callback</main>' }),
    )
    // ast-grep-ignore: playwright-no-query-string-navigation -- OAuth authorization URL (/authorize?...) is the deep-link entry point under test
    await navigateTo(page, `/authorize?${authorize.toString()}`)

    await expect(page.getByTestId('oauth-consent-sensitive-scopes')).toHaveCount(0)
    await expect(page.getByTestId('oauth-consent-scopes')).toContainText(
      'excluding financial profile',
    )
    await page.getByTestId('oauth-consent-deny').click()
    await expect(page).toHaveURL(new RegExp(`^${RegExp.escape(redirectUri)}\\?`))
    const callback = new URL(page.url())
    expect(callback.searchParams.get('error')).toBe('access_denied')
    expect(callback.searchParams.get('code')).toBeNull()
    expect(callback.searchParams.get('state')).toBe(state)
  })
})

type MetadataRequestContext = {
  get(path: string): Promise<{ status(): number; text(): Promise<string> }>
}

// MCP clients learn the canonical resource from RFC 9728 metadata rather than hardcoding an origin.
async function discoverUserMcpResource(context: MetadataRequestContext): Promise<string> {
  const response = await context.get(USER_MCP_RESOURCE_METADATA_PATH)
  const body = await response.text()
  expect(response.status(), body).toBe(200)
  return (JSON.parse(body) as { resource: string }).resource
}
