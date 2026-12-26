import { v7 } from 'uuid'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createTestUser, insertTestOAuthAccount } from '@voucha/test-helpers'
import { answerPostgresReadsForTest } from '@voucha/test-helpers/injected-failures'
import { observeTestPostgresQueryPools } from '@voucha/test-helpers/postgres-query-pool-observer'
import { upsertUser } from './create.mts'
import {
  createEmailUnsubscribeUrl,
  unsubscribeEmailToken,
  updateEmailPreferences,
} from './email-preferences.mts'
import { suspendUser, unsuspendUser } from './suspension.mts'

describe('user reads after a write use the primary', () => {
  it('suspendUser and unsuspendUser return the state they committed', async () => {
    const admin = await createTestUser({ administrator: true })
    const user = await createTestUser()
    const suspended = await observeTestPostgresQueryPools('/* getPrivateUserByAny */', () =>
      suspendUser(admin, user.id, 'allow'),
    )
    const unsuspended = await observeTestPostgresQueryPools('/* getPrivateUserByAny */', () =>
      unsuspendUser(admin, user.id),
    )
    // The first read only checks the target; the transaction rechecks it.
    expect(suspended.pools).toEqual(['read', 'write'])
    expect(unsuspended.pools).toEqual(['read', 'write'])
    expect(suspended.result.suspended_at).toBeTruthy()
    expect(unsuspended.result.suspended_at).toBeNull()
  })

  it('email preference updates return the preferences they stored', async () => {
    const user = await createTestUser()
    const token = new URL(createEmailUnsubscribeUrl(user.id, 'news_digest')).searchParams.get(
      'token',
    )!
    const updated = await observeTestPostgresQueryPools('/* getUserPrivacySettings */', () =>
      updateEmailPreferences(user.id, { is_engagement_emails_enabled: false }),
    )
    const unsubscribed = await observeTestPostgresQueryPools('/* getUserPrivacySettings */', () =>
      unsubscribeEmailToken(token),
    )
    expect(updated.pools).toEqual(['write'])
    expect(unsubscribed.pools).toEqual(['write'])
    expect(updated.result.is_engagement_emails_enabled).toBe(false)
  })

  it('a lost OAuth sign-up race signs in the winner', async () => {
    const providerUserId = `test-facebook-${v7()}`
    const account = await insertTestOAuthAccount('facebook', providerUserId, null)
    const options = {
      oauthAccount: { provider: 'facebook' as const, account },
      sessionId: v7(),
      deviceId: v7(),
    }
    const winner = await upsertUser(options)
    // The first lookup runs before the winner commits; only the recovery lookup may find it.
    onTestFinished(answerPostgresReadsForTest('/* getOAuthAccountByProviderUserId */', [[]]))

    const { pools, result } = await observeTestPostgresQueryPools(
      '/* getOAuthAccountByProviderUserId */',
      () => upsertUser(options),
    )

    expect(result.id).toBe(winner.id)
    expect(pools.at(-1)).toBe('write')
  })
})
