import { verifyPhoneNumber } from '@modules/utils'
import { v7 } from 'uuid'
import { describe, expect, it, onTestFinished } from 'vitest'
import {
  createRandomEmailAddress,
  createRandomPhoneNumber,
  createTestUser,
  insertTestOAuthAccount,
} from '@voucha/test-helpers'
import { answerPostgresWritesForTest } from '@voucha/test-helpers/injected-failures'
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
    expect(suspended.pools).toEqual(['write'])
    expect(unsuspended.pools).toEqual(['write'])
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

  it('sign-in finds an existing account on the primary', async () => {
    const providerUserId = `test-facebook-${v7()}`
    const account = await insertTestOAuthAccount('facebook', providerUserId, null)
    const session = { sessionId: v7(), deviceId: v7() }
    const oauth = { oauthAccount: { provider: 'facebook' as const, account }, ...session }
    const email = { emailAddress: createRandomEmailAddress(), ...session }
    const phone = { phoneNumber: verifyPhoneNumber(createRandomPhoneNumber()), ...session }
    const oauthUser = await upsertUser(oauth)
    const emailUser = await upsertUser(email)
    const phoneUser = await upsertUser(phone)

    const byOAuth = await observeTestPostgresQueryPools(
      '/* getOAuthAccountByProviderUserId */',
      () => upsertUser(oauth),
    )
    const byEmail = await observeTestPostgresQueryPools('/* getPrivateUserByAny */', () =>
      upsertUser(email),
    )
    const byPhone = await observeTestPostgresQueryPools('/* getPrivateUserByAny */', () =>
      upsertUser(phone),
    )

    expect(byOAuth.result.id).toBe(oauthUser.id)
    expect(byOAuth.pools).toEqual(['write'])
    expect(byEmail.result.id).toBe(emailUser.id)
    expect(byEmail.pools).toEqual(['write'])
    expect(byPhone.result.id).toBe(phoneUser.id)
    expect(byPhone.pools).toEqual(['write'])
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
    onTestFinished(answerPostgresWritesForTest('/* getOAuthAccountByProviderUserId */', [[]]))

    const { pools, result } = await observeTestPostgresQueryPools(
      '/* getOAuthAccountByProviderUserId */',
      () => upsertUser(options),
    )

    expect(result.id).toBe(winner.id)
    expect(pools.at(-1)).toBe('write')
  })
})
