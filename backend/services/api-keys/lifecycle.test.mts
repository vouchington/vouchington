import { observeTestPostgresClientQueries } from '@voucha/test-helpers/postgres-query-pool-observer'
import { beforeAll, describe, expect, it } from 'vitest'
import { createTestUser, insertTestTotpAuthenticator } from '@voucha/test-helpers'
import {
  setTestApiKeyExpiry,
  getTestApiKeyLifecycle,
  countTestApiKeysForUser,
} from '@voucha/test-helpers/entities/api-keys'
import { addUserRole } from '../users/roles-permissions.mts'
import { processUserDeletionCredentialsBatch } from '../users/delete-phase-credentials.mts'
import { softDeleteUser } from '@voucha/test-helpers/entities/users-lifecycle'
import { validateApiKey, validateApiKeyForMcpAudience } from './validate.mts'
import { revokeApiKey } from './revoke.mts'
import { claimApiKeyExpiryReminder, getApiKeysDueForExpiryReminder } from './expiry-reminders.mts'
import { createTestApiKey, rotateTestApiKey } from '@voucha/test-helpers/api-keys'
import { createTestReAuthenticationClaim } from '@voucha/test-helpers/re-authentication'
import { createApiKey } from './create.mts'
import { rotateApiKey } from './rotate.mts'
import { deleteUserForTest } from '@voucha/test-helpers/services/users/delete-test-support'

describe('API key lifetime and rotation', () => {
  beforeAll(() => {
    process.env.API_KEY_CHECKSUM_SECRET ??= 'synthetic API key checksum secret for lifecycle tests'
  })

  it.each(['create', 'rotate'] as const)(
    'rejects %s when deletion commits after the confirmation',
    async action => {
      const user = await createTestUser()
      const existing = await createTestApiKey(user.id, 'rss', 'Existing', ['rss:read'])
      const before = await countTestApiKeysForUser(user.id)
      const claim = await createTestReAuthenticationClaim(user.id)
      await softDeleteUser(user.id)

      await expect(
        action === 'create'
          ? createApiKey(claim, 'rss', 'Late', ['rss:read'])
          : rotateApiKey(claim, existing.apiKey.id),
      ).rejects.toMatchObject({ status: 404 })
      expect(await countTestApiKeysForUser(user.id)).toBe(before)
    },
  )

  it('rejects a key immediately when its owner is deleted', async () => {
    const user = await createTestUser()
    const { rawKey } = await createTestApiKey(user.id, 'rss', 'Deleted owner', ['rss:read'])
    expect((await validateApiKey(rawKey, 'rss:read')).valid).toBe(true)
    await softDeleteUser(user.id)
    expect(await validateApiKey(rawKey, 'rss:read')).toEqual({ valid: false })
  })

  it('defaults ordinary keys to 90 days and administrator keys to 30', async () => {
    for (const administrator of [false, true]) {
      const user = await createTestUser({ administrator })
      const { apiKey } = await createTestApiKey(user.id, 'rss', 'Default lifetime', ['rss:read'])
      const row = await getTestApiKeyLifecycle(apiKey.id)
      expect(Number(row.lifetime_seconds)).toBeCloseTo((administrator ? 30 : 90) * 86400, -1)
    }
  })

  it.each([null, 365] as const)('rejects administrator lifetime %s', async lifetime => {
    const user = await createTestUser({ administrator: true })
    await expect(
      createTestApiKey(user.id, 'rss', 'Invalid', ['rss:read'], lifetime),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('accepts the exact administrator maximum before and after rotation', async () => {
    const user = await createTestUser({ administrator: true })
    const old = await createTestApiKey(user.id, 'mcp', 'Maximum lifetime', ['mcp.user:read'], 90)
    expect((await validateApiKeyForMcpAudience(old.rawKey, 'user')).valid).toBe(true)
    const replacement = await rotateTestApiKey(user.id, old.apiKey.id)
    expect((await validateApiKeyForMcpAudience(replacement.rawKey, 'user')).valid).toBe(true)
    expect(Number((await getTestApiKeyLifecycle(replacement.apiKey.id)).lifetime_seconds)).toBe(
      90 * 86400,
    )
  })

  it.each(['rss', 'mcp'] as const)(
    'rejects expired %s keys exactly like revoked keys',
    async type => {
      const user = await createTestUser()
      const permission = type === 'rss' ? 'rss:read' : 'mcp.user:read'
      const expired = await createTestApiKey(user.id, type, 'Expired', [permission])
      const revoked = await createTestApiKey(user.id, type, 'Revoked', [permission])
      await setTestApiKeyExpiry(expired.apiKey.id, new Date(Date.now() - 1000))
      await revokeApiKey(user.id, revoked.apiKey.id)
      expect(await validateApiKey(expired.rawKey, permission)).toEqual({ valid: false })
      expect(await validateApiKey(revoked.rawKey, permission)).toEqual({ valid: false })
      expect(await validateApiKeyForMcpAudience(expired.rawKey, 'user')).toEqual({ valid: false })
      expect((await getTestApiKeyLifecycle(expired.apiKey.id)).last_used_at).toBeNull()
    },
  )

  it.each([null, 365] as const)(
    'rejects newly promoted administrator lifetime %s and repairs rotation',
    async days => {
      const user = await createTestUser()
      const old = await createTestApiKey(user.id, 'mcp', 'Promoted', ['mcp.user:read'], days)
      expect((await validateApiKeyForMcpAudience(old.rawKey, 'user')).valid).toBe(true)
      await insertTestTotpAuthenticator(user.id, `administrator-promotion-${crypto.randomUUID()}`)
      await addUserRole(user.id, 'administrator')
      expect(await validateApiKeyForMcpAudience(old.rawKey, 'user')).toEqual({ valid: false })
      const replacement = await rotateTestApiKey(user.id, old.apiKey.id)
      expect((await validateApiKeyForMcpAudience(replacement.rawKey, 'user')).valid).toBe(true)
      expect(
        Number((await getTestApiKeyLifecycle(replacement.apiKey.id)).lifetime_seconds),
      ).toBeCloseTo(30 * 86400, -1)
    },
  )

  it('preserves owner, label, permissions and lifetime with 24-hour overlap', async () => {
    const user = await createTestUser()
    const old = await createTestApiKey(user.id, 'rss', 'Feed reader', ['rss:read'], 30)
    const replacement = await rotateTestApiKey(user.id, old.apiKey.id)
    expect(replacement.apiKey).toMatchObject({
      user_id: user.id,
      label: 'Feed reader',
      permissions: ['rss:read'],
      type: 'rss',
    })
    const row = await getTestApiKeyLifecycle(old.apiKey.id)
    expect(row.replaced_by_api_key_id).toBe(replacement.apiKey.id)
    // The update trigger and overlap deadline use the same PostgreSQL transaction timestamp.
    expect(row.expires_at).toEqual(new Date(row.updated_at.getTime() + 24 * 3600000))
    expect((await validateApiKey(old.rawKey, 'rss:read')).valid).toBe(true)
    expect((await validateApiKey(replacement.rawKey, 'rss:read')).valid).toBe(true)
    await expect(rotateTestApiKey(user.id, old.apiKey.id)).rejects.toMatchObject({ status: 409 })
    await expect(rotateTestApiKey(user.id, replacement.apiKey.id)).resolves.toBeDefined()
  })

  it('never extends a sooner deadline and keeps no-expiry replacements unlimited', async () => {
    const user = await createTestUser()
    const old = await createTestApiKey(user.id, 'rss', 'Soon', ['rss:read'], null)
    const unlimited = await rotateTestApiKey(user.id, old.apiKey.id)
    expect(unlimited.apiKey.expires_at).toBeNull()
    const soon = new Date(Date.now() + 3600000)
    await setTestApiKeyExpiry(unlimited.apiKey.id, soon)
    await rotateTestApiKey(user.id, unlimited.apiKey.id)
    expect((await getTestApiKeyLifecycle(unlimited.apiKey.id)).expires_at).toEqual(soon)
  })

  it('permits only one concurrent replacement and hides other owners keys', async () => {
    const user = await createTestUser()
    const stranger = await createTestUser()
    const old = await createTestApiKey(user.id, 'rss', 'Concurrent', ['rss:read'])
    await expect(rotateTestApiKey(stranger.id, old.apiKey.id)).rejects.toMatchObject({
      status: 404,
    })
    const results = await Promise.allSettled([
      rotateTestApiKey(user.id, old.apiKey.id),
      rotateTestApiKey(user.id, old.apiKey.id),
    ])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  })

  it('rolls back the replacement insert when linking the old row fails', async () => {
    const user = await createTestUser()
    const old = await createTestApiKey(user.id, 'rss', 'Atomic failure', ['rss:read'])
    const original = await getTestApiKeyLifecycle(old.apiKey.id)
    await expect(
      observeTestPostgresClientQueries(
        () => rotateTestApiKey(user.id, old.apiKey.id),
        async query => {
          if (query.text.includes('/* linkRotatedApiKey */')) throw new Error('link failed')
        },
      ),
    ).rejects.toBeInstanceOf(Error)
    expect(await countTestApiKeysForUser(user.id)).toBe(1)
    expect(await getTestApiKeyLifecycle(old.apiKey.id)).toEqual(original)
    expect((await validateApiKey(old.rawKey, 'rss:read')).valid).toBe(true)
  })

  it('deletes both old and replacement keys with their owner', async () => {
    const user = await createTestUser()
    const old = await createTestApiKey(user.id, 'rss', 'Deleted owner', ['rss:read'])
    const replacement = await rotateTestApiKey(user.id, old.apiKey.id)
    await deleteUserForTest(user, user)
    for (let batch = 0; batch < 20; batch++) {
      if (!(await processUserDeletionCredentialsBatch(user.id, 100)).hasMore) break
    }
    expect(await countTestApiKeysForUser(user.id)).toBe(0)
    expect(await validateApiKey(old.rawKey, 'rss:read')).toEqual({ valid: false })
    expect(await validateApiKey(replacement.rawKey, 'rss:read')).toEqual({ valid: false })
  })

  it('claims an eligible reminder once under concurrent retries and excludes revoked/replaced keys', async () => {
    const user = await createTestUser()
    const due = await createTestApiKey(user.id, 'rss', 'Due', ['rss:read'])
    await setTestApiKeyExpiry(due.apiKey.id, new Date(Date.now() + 6 * 86400000))
    let page = await getApiKeysDueForExpiryReminder()
    while (page.nextCursor && !page.ids.includes(due.apiKey.id)) {
      page = await getApiKeysDueForExpiryReminder(page.nextCursor)
    }
    expect(page.ids).toContain(due.apiKey.id)
    expect(
      (
        await Promise.all([
          claimApiKeyExpiryReminder(due.apiKey.id),
          claimApiKeyExpiryReminder(due.apiKey.id),
        ])
      ).filter(Boolean),
    ).toHaveLength(1)
    expect(await claimApiKeyExpiryReminder(due.apiKey.id)).toBe(false)
    const revoked = await createTestApiKey(user.id, 'rss', 'Revoked', ['rss:read'])
    await setTestApiKeyExpiry(revoked.apiKey.id, new Date(Date.now() + 6 * 86400000))
    await revokeApiKey(user.id, revoked.apiKey.id)
    expect(await claimApiKeyExpiryReminder(revoked.apiKey.id)).toBe(false)
    const replaced = await createTestApiKey(user.id, 'rss', 'Replaced', ['rss:read'])
    await rotateTestApiKey(user.id, replaced.apiKey.id)
    expect(await claimApiKeyExpiryReminder(replaced.apiKey.id)).toBe(false)
  })
})
