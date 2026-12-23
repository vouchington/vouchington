import type { Page } from '@playwright/test'
import { createDeviceAndSessionTokens } from '../../backend/services/jwt-session/index.mts'
import { mintUuidv7 as mintUUIDv7 } from '@vouchington/session-jwt'
import type { createTestUser } from '../../backend/test-helpers/index.mts'
import type { PrivateUser } from '../../backend/services/users/types.mts'
import { TEST_USER_ID } from '../../integration-tests/web/helpers/constants.mts'
import { randomSuffix } from 'vouchington-tooling/playwright'
import { cookieOrigin } from './cookie-origin.mts'

export const TEST_USER_USERNAME = 'tests'

type LoginAsUserDependencies = {
  createDeviceAndSessionTokens: typeof createDeviceAndSessionTokens
  createVerifiedMfaTestSession: typeof import('../../backend/test-helpers/authenticated-session.mts').createVerifiedMfaTestSession
  hasCurrentMfaRequiredRole: typeof import('../../backend/test-helpers/authenticated-session.mts').hasCurrentMfaRequiredRole
  mintUUIDv7: typeof mintUUIDv7
  cookieOrigin: typeof cookieOrigin
}

export async function loginAsTestUser(
  page: Page,
  dependencies?: Partial<LoginAsUserDependencies>,
): Promise<void> {
  await loginAsMfaUser(page, TEST_USER_ID, dependencies)
}

/** Complete a TOTP challenge for the seeded administrator before injecting its cookies. */
export async function loginAsAdmin(
  page: Page,
  dependencies?: Partial<LoginAsUserDependencies>,
): Promise<void> {
  await loginAsMfaUser(page, TEST_USER_ID, dependencies)
}

/** Complete a TOTP challenge for a specific enrolled administrator or site moderator. */
export async function loginAsMfaUser(
  page: Page,
  userId: string,
  dependencies?: Partial<LoginAsUserDependencies>,
): Promise<void> {
  const createVerifiedMfaTestSession =
    dependencies?.createVerifiedMfaTestSession ??
    (await import('../../backend/test-helpers/authenticated-session.mts'))
      .createVerifiedMfaTestSession
  const userAgent = await page.evaluate(() => navigator.userAgent)
  const tokens = await createVerifiedMfaTestSession(userId, { user_agent: userAgent })
  await setSessionCookies(page, tokens, dependencies?.cookieOrigin ?? cookieOrigin)
}

// Creates device + session JWTs directly and injects them as cookies, bypassing
// the email login API. This prevents concurrent loginAsTestUser
// calls from clearing passkeys inserted by a concurrent passkeys test.
//
// Injects cookies for the project's baseURL origin without loading a page. It performs NO
// post-login navigation (no /feed/news) — callers issue
// their own navigateTo(), so an intermediate feed render would be wasted work.
export async function loginAsUser(
  page: Page,
  userId: string,
  dependencies?: Partial<LoginAsUserDependencies>,
): Promise<void> {
  // A staff role is withheld from a session without a second factor.
  const holdsStaffRole =
    dependencies?.hasCurrentMfaRequiredRole ??
    (await import('../../backend/test-helpers/authenticated-session.mts')).hasCurrentMfaRequiredRole
  if (await holdsStaffRole(userId)) return loginAsMfaUser(page, userId, dependencies)
  await loginWithoutSecondFactor(page, userId, dependencies)
}

/** A session with no verified factor, which carries no administrator or site moderator role. */
export async function loginWithoutSecondFactor(
  page: Page,
  userId: string,
  dependencies?: Partial<LoginAsUserDependencies>,
): Promise<void> {
  const createTokens = dependencies?.createDeviceAndSessionTokens ?? createDeviceAndSessionTokens
  const createUUIDv7 = dependencies?.mintUUIDv7 ?? mintUUIDv7
  const did = createUUIDv7()
  const userAgent = await page.evaluate(() => navigator.userAgent)
  const { deviceToken, sessionToken } = await createTokens({
    did,
    uid: userId,
    deviceContext: { user_agent: userAgent },
  })
  await setSessionCookies(
    page,
    { deviceToken, sessionToken },
    dependencies?.cookieOrigin ?? cookieOrigin,
  )
}

async function setSessionCookies(
  page: Page,
  tokens: Awaited<ReturnType<typeof createDeviceAndSessionTokens>>,
  origin: typeof cookieOrigin,
): Promise<void> {
  const url = origin()
  await page.context().addCookies([
    { name: 'dt', value: tokens.deviceToken.token, url, httpOnly: true, sameSite: 'Lax' },
    { name: 'st', value: tokens.sessionToken.token, url, httpOnly: true, sameSite: 'Lax' },
  ])
}

// Creates a site moderator user (has 'moderator' role, no 'administrator' role).
// The caller is responsible for calling loginAsUser(page, user.id) and then
// navigateTo() to the target route.
export async function createSiteModeratorUser(): Promise<PrivateUser> {
  // Dynamic import keeps backend/test-helpers out of the module-level import
  // graph so auth unit tests can load this file without a running Valkey instance.
  const { createTestUser: _createTestUser } = await import('../../backend/test-helpers/index.mts')
  const user = await _createTestUser({
    username: `pw-mod-${randomSuffix()}`,
    extraRoles: ['moderator'],
  })
  if (!user) throw new Error('createSiteModeratorUser: failed to create user')
  return user
}

// Creates a fully isolated fresh user (no follows, votes, posts, saves, or
// notifications) and logs them in via cookie injection. Use this instead of
// AUTH_STATE for any spec that asserts activity-derived state — the seeded
// test user carries accumulated follows, votes, saves, and notifications that
// make such assertions non-deterministic across runs.
//
// Like loginAsUser, it does NOT navigate after login — the caller issues its
// own navigateTo(). Returns the newly created user so the spec can seed
// related entities (follows, votes, etc.) owned by or targeted at this user.
export async function withCleanUser(
  page: Page,
  options?: Parameters<typeof createTestUser>[0],
): Promise<PrivateUser> {
  // Dynamic import keeps backend/test-helpers (and its Valkey pool) out of the
  // module-level import graph so the auth unit tests can load this file without
  // a running Valkey instance.
  const { createTestUser: _createTestUser } = await import('../../backend/test-helpers/index.mts')
  const user = await _createTestUser({ username: `pw-clean-${randomSuffix()}`, ...options })
  if (!user) throw new Error('withCleanUser: failed to create user')
  await loginAsUser(page, user.id)
  return user
}
