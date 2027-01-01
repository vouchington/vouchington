import { beforeAll, describe, expect, it } from 'vitest'
import { withTestOwnedPostgresWait } from '@voucha/test-helpers/postgres-client-lock-observer'
import {
  beginTransaction,
  getTestPostgresBackendProcessId,
  createTestUser,
} from '@voucha/test-helpers'
import type { PrivateUser } from '@voucha/types/entities/user'
import { ensureConsentVersion, grantConsent } from './create.mts'
import { getActiveConsents } from './get.mts'
import { revokeConsent } from './revoke.mts'

describe('user-consents service', () => {
  let user: PrivateUser

  beforeAll(async () => {
    user = await createTestUser()
  })

  it('grants consent and shows as active', async () => {
    await grantConsent(user.id, 'privacy_policy', '1.0')

    const active = await getActiveConsents(user.id)
    expect(active.map(consent => consent.consent_type)).toContain('privacy_policy')
  })

  it('revokes consent and shows as inactive', async () => {
    await grantConsent(user.id, 'terms_of_service', '1.0')
    await revokeConsent(user.id, 'terms_of_service')

    const active = await getActiveConsents(user.id)
    expect(active.map(consent => consent.consent_type)).not.toContain('terms_of_service')
  })

  it('granting a new version supersedes the old one', async () => {
    const first = await grantConsent(user.id, 'cookie_analytics', '1.0')
    const second = await grantConsent(user.id, 'cookie_analytics', '2.0')

    const consents = await getActiveConsents(user.id)
    const active = consents.filter(c => c.consent_type === 'cookie_analytics')
    expect(active).toHaveLength(1)
    expect(active[0].id).toBe(second.id)
    expect(active[0].version).toBe('2.0')

    expect(first.id).not.toBe(second.id)
  })

  it('granting the same version revokes the previous active row and inserts a new one', async () => {
    const uniqueUser = await createTestUser()
    const first = await grantConsent(uniqueUser.id, 'privacy_policy', '1.0')
    const second = await grantConsent(uniqueUser.id, 'privacy_policy', '1.0')

    const active = (await getActiveConsents(uniqueUser.id)).filter(
      row => row.consent_type === 'privacy_policy',
    )
    expect(active).toHaveLength(1)
    expect(active[0].id).toBe(second.id)
    expect(active[0].version).toBe('1.0')
    expect(first.id).not.toBe(second.id)
  })

  it('applies the requested version when a concurrent grant replaces the active consent', async () => {
    const { id } = await createTestUser()
    await grantConsent(id, 'privacy_policy', '1.0')
    await using holder = await beginTransaction()
    await grantConsent(id, 'privacy_policy', '2.0', { query: holder })
    const holderProcessId = await getTestPostgresBackendProcessId(holder)
    await withTestOwnedPostgresWait(
      {
        holderProcessId,
        pool: 'write',
        lock: { kind: 'transaction' },
        queryMarker: 'ensureConsentVersion',
        releaseHolder: () => holder[Symbol.asyncDispose](),
      },
      async waitForLock => {
        const upgrade = ensureConsentVersion(id, 'privacy_policy', '3.0')
        await waitForLock(upgrade)
        await holder.commit()
        await upgrade
      },
    )
    const active = await getActiveConsents(id)
    expect(
      active.filter(row => row.consent_type === 'privacy_policy').map(row => row.version),
    ).toEqual(['3.0'])
  })

  it('getActiveConsents returns all active consents', async () => {
    const uniqueUser = await createTestUser()
    await grantConsent(uniqueUser.id, 'privacy_policy', '1.0')
    await grantConsent(uniqueUser.id, 'terms_of_service', '1.0')

    const consents = await getActiveConsents(uniqueUser.id)
    const types = consents.map(c => c.consent_type)
    expect(types).toContain('privacy_policy')
    expect(types).toContain('terms_of_service')
  })
})
