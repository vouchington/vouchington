import {
  withCapturedTestQueries,
  countCapturedQueriesByAnnotation,
} from '@voucha/test-helpers/query-capture'
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest'
import {
  deleteDynamicConfigFieldsForTest,
  overrideDynamicConfigFieldsForTest,
  overrideUncheckedDynamicConfigFieldsForTest,
  snapshotDynamicConfigFieldsForTest,
} from '@voucha/test-helpers/dynamic-config'
import {
  getTestOAuthAccessTokenWriteState,
  setTestOAuthAccessTokenLastUsedAt,
  startPausedTestOAuthAccessTokenRevocation,
} from '@voucha/test-helpers/entities/oauth-access-tokens'
import { createTestUserDirect } from '@voucha/test-helpers/entities/users'
import { revokeTestOAuthGrant } from '@voucha/test-helpers/entities/oauth-authorization-server'
import {
  issueTestOAuthTokens,
  issueTestOAuthTokensForClient,
} from '@voucha/test-helpers/services/oauth-authorization-server/test-support'
import { isOAuthAccessToken, validateOAuthAccessToken } from './access-tokens.mts'
import {
  getOAuthAccessTokenLastUsedWriteIntervalSeconds,
  OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS,
  oauthAuthorizationServerConfig,
} from './config.mts'

describe('isOAuthAccessToken', () => {
  it('recognizes issued access tokens but not refresh tokens or API keys', async () => {
    const tokens = await issueTestOAuthTokens(await createTestUserDirect())

    expect(isOAuthAccessToken(tokens.access_token)).toBe(true)
    expect(isOAuthAccessToken(tokens.refresh_token)).toBe(false)
    expect(isOAuthAccessToken(`voucha_mcp_${'0'.repeat(32)}_${'0'.repeat(16)}`)).toBe(false)
  })
})

describe('validateOAuthAccessToken last_used_at write throttling', () => {
  let restoreSnapshot: (() => void) | undefined

  beforeEach(() => {
    restoreSnapshot = snapshotDynamicConfigFieldsForTest([oauthAuthorizationServerConfig])
  })

  afterEach(() => {
    restoreSnapshot?.()
    restoreSnapshot = undefined
  })

  it('writes last_used_at once across two validations inside the configured interval', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(oauthAuthorizationServerConfig, {
        access_token_last_used_write_interval_seconds: 3600,
      }),
    )
    const user = await createTestUserDirect()
    const tokens = await issueTestOAuthTokens(user)
    const initial = await getTestOAuthAccessTokenWriteState(tokens.access_token)
    expect(initial?.last_used_at).toBeNull()

    await expect(validateOAuthAccessToken(tokens.access_token, 'user')).resolves.toMatchObject({
      user_id: user.id,
    })
    const afterFirst = await getTestOAuthAccessTokenWriteState(tokens.access_token)
    expect(afterFirst?.last_used_at).toBeInstanceOf(Date)
    expect(afterFirst?.ctid).not.toBe(initial?.ctid)

    const { result, queries } = await withCapturedTestQueries(() =>
      validateOAuthAccessToken(tokens.access_token, 'user'),
    )
    expect(result).toMatchObject({ user_id: user.id })
    expect(countCapturedQueriesByAnnotation(queries, 'validateOAuthAccessToken touch')).toBe(0)
    const afterSecond = await getTestOAuthAccessTokenWriteState(tokens.access_token)
    expect(afterSecond).toEqual(afterFirst)
  })

  it('writes last_used_at again once the configured interval has elapsed', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(oauthAuthorizationServerConfig, {
        access_token_last_used_write_interval_seconds: 3600,
      }),
    )
    const user = await createTestUserDirect()
    const tokens = await issueTestOAuthTokens(user)
    await validateOAuthAccessToken(tokens.access_token, 'user')

    const staleAt = new Date(Date.now() - 3605 * 1000)
    await setTestOAuthAccessTokenLastUsedAt(tokens.access_token, staleAt)
    const beforeRefresh = await getTestOAuthAccessTokenWriteState(tokens.access_token)

    await expect(validateOAuthAccessToken(tokens.access_token, 'user')).resolves.toMatchObject({
      user_id: user.id,
    })
    const afterRefresh = await getTestOAuthAccessTokenWriteState(tokens.access_token)
    expect(afterRefresh?.ctid).not.toBe(beforeRefresh?.ctid)
    expect(afterRefresh?.last_used_at?.getTime()).toBeGreaterThan(staleAt.getTime())
  })

  it('writes on consecutive validations when interval is 0 and rejects out-of-range config values', async () => {
    expect(OAUTH_ACCESS_TOKEN_LAST_USED_WRITE_INTERVAL_DEFAULT_SECONDS).toBe(3600)
    onTestFinished(
      deleteDynamicConfigFieldsForTest(oauthAuthorizationServerConfig, [
        'access_token_last_used_write_interval_seconds',
      ]),
    )
    expect(getOAuthAccessTokenLastUsedWriteIntervalSeconds()).toBe(3600)
    for (const invalid of [-1, 86_401, 1.5]) {
      onTestFinished(
        overrideUncheckedDynamicConfigFieldsForTest(oauthAuthorizationServerConfig, {
          access_token_last_used_write_interval_seconds: invalid,
        }),
      )
      expect(getOAuthAccessTokenLastUsedWriteIntervalSeconds()).toBe(3600)
    }

    onTestFinished(
      overrideDynamicConfigFieldsForTest(oauthAuthorizationServerConfig, {
        access_token_last_used_write_interval_seconds: 0,
      }),
    )
    const user = await createTestUserDirect()
    const tokens = await issueTestOAuthTokens(user)

    await validateOAuthAccessToken(tokens.access_token, 'user')
    const afterFirst = await getTestOAuthAccessTokenWriteState(tokens.access_token)
    await validateOAuthAccessToken(tokens.access_token, 'user')
    const afterSecond = await getTestOAuthAccessTokenWriteState(tokens.access_token)

    expect(afterSecond?.ctid).not.toBe(afterFirst?.ctid)
  })

  it('does not record usage for the wrong audience', async () => {
    const tokens = await issueTestOAuthTokens(await createTestUserDirect())
    await expect(validateOAuthAccessToken(tokens.access_token, 'admin')).resolves.toBeNull()
    expect((await getTestOAuthAccessTokenWriteState(tokens.access_token))?.last_used_at).toBeNull()
  })

  it('skips the touch when the grant is revoked', async () => {
    const { tokens, clientId } = await issueTestOAuthTokensForClient(await createTestUserDirect())
    await revokeTestOAuthGrant(clientId)
    await expect(validateOAuthAccessToken(tokens.access_token, 'user')).resolves.toBeNull()
    expect((await getTestOAuthAccessTokenWriteState(tokens.access_token))?.last_used_at).toBeNull()
  })

  it('rejects a token if concurrent revocation commits while the last_used_at update waits', async () => {
    onTestFinished(
      overrideDynamicConfigFieldsForTest(oauthAuthorizationServerConfig, {
        access_token_last_used_write_interval_seconds: 3600,
      }),
    )
    const user = await createTestUserDirect()
    const tokens = await issueTestOAuthTokens(user)
    const pausedRevocation = await startPausedTestOAuthAccessTokenRevocation(tokens.access_token)
    try {
      const validation = validateOAuthAccessToken(tokens.access_token, 'user')
      await pausedRevocation.waitForWriters('/* validateOAuthAccessToken touch */', 1)
      await pausedRevocation.commit()
      await expect(validation).resolves.toBeNull()
      const state = await getTestOAuthAccessTokenWriteState(tokens.access_token)
      expect(state?.last_used_at).toBeNull()
    } finally {
      pausedRevocation.release()
      await pausedRevocation.completed
    }
  })
})
