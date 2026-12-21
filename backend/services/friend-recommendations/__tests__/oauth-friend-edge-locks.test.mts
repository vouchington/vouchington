import { describe, expect, it } from 'vitest'
import { FRIEND_SYNC_PROVIDERS } from '@voucha/config/friend-sync'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import {
  createRandomTestProviderUserId,
  insertTestOAuthAccount,
} from '@voucha/test-helpers/entities/oauth-accounts'
import { holdTestOAuthAccountRow } from '@voucha/test-helpers/entities/oauth-friend-edge-locks'

describe('holdTestOAuthAccountRow', () => {
  it.each(FRIEND_SYNC_PROVIDERS)('locks the requested %s account in both modes', async provider => {
    const id = crypto.randomUUID()
    await insertTestOAuthAccount(provider, createRandomTestProviderUserId(), null, id)
    for (const mode of ['SHARE', 'UPDATE'] as const) {
      const statements = await captureScopedTestQueries(async () => {
        const lock = await holdTestOAuthAccountRow(provider, id, mode)
        await lock.release()
      })
      const locks = statements.filter(({ text }) => text.includes('holdTestOAuthAccountRow'))
      expect(locks).toHaveLength(1)
      expect(locks[0].text.replace(/\s+/g, ' ')).toContain(
        `FROM ${provider}_accounts WHERE id = $1::uuid FOR ${mode}`,
      )
      expect(locks[0].values).toEqual([id])
    }
  })
})
