import type { QueryExecutor } from '@data-stores/psql'
import { describe, expect, it } from 'vitest'
import { providers, type OAuthProvider } from './_oauth-config-support.mts'
import {
  connectTestOAuthAccount,
  deleteTestOAuthAccount,
  getTestOAuthAccountEmailDomainHostnameId,
  setTestOAuthAccountData,
} from './oauth-accounts.mts'
import {
  backdateOAuthAccountUnlinkedAt,
  getOAuthAccountCreatedAt,
  getOAuthAccountUnlinkedAt,
  oauthAccountExistsByProviderUserId,
  setOAuthAccountRetentionTime,
} from './oauth-account-retention.mts'

function captureQueries() {
  const calls: unknown[] = []
  const query: QueryExecutor = async (sql, values) => {
    if (typeof sql !== 'string') throw new TypeError('Expected SQL text')
    calls.push([sql.replace(/\s+/g, ' ').trim(), values])
    return { rows: [], rowCount: 1, command: '', oid: 0, fields: [] }
  }
  return { calls, query }
}

describe.each(providers)('$name account queries', ({ name }) => {
  const table = `${name}_accounts`
  const key = `${name}_user_id`
  const id = 'external-id'
  it('targets the provider account and binds user and payload separately', async () => {
    const { calls, query } = captureQueries()
    await connectTestOAuthAccount(name, 'owner', id, query)
    await setTestOAuthAccountData(name, id, { active: true }, query)
    await deleteTestOAuthAccount(name, id, query)
    expect(calls).toEqual([
      [
        `/* connectTestOAuthAccount */ UPDATE ${table} SET user_id = $1 WHERE ${key} = $2`,
        ['owner', id],
      ],
      [
        `/* setTestOAuthAccountData */ UPDATE ${table} SET ${name}_user_data = $1 WHERE ${key} = $2`,
        ['{"active":true}', id],
      ],
      [`/* deleteTestOAuthAccount */ DELETE FROM ${table} WHERE ${key} = $1`, [id]],
    ])
  })
  it('keeps the account ID and both timestamp bind positions', async () => {
    const { calls, query } = captureQueries()
    const date = new Date('2025-01-01T00:00:00Z')
    const account = await setOAuthAccountRetentionTime(name, id, date, query)
    await backdateOAuthAccountUnlinkedAt(name, id, date, query)
    expect(calls).toEqual([
      [
        `/* setOAuthAccountRetentionTime */ UPDATE ${table} SET id = $1, unlinked_at = $3 WHERE ${key} = $2`,
        [account, id, date],
      ],
      [
        `/* backdateOAuthAccountUnlinkedAt */ UPDATE ${table} SET unlinked_at = $1 WHERE ${key} = $2`,
        [date, id],
      ],
    ])
  })
  it('reads retention fields by provider user ID', async () => {
    const { calls, query } = captureQueries()
    await getOAuthAccountCreatedAt(name, id, query)
    await getOAuthAccountUnlinkedAt(name, id, query)
    await oauthAccountExistsByProviderUserId(name, id, query)
    expect(calls).toEqual([
      [`/* getOAuthAccountCreatedAt */ SELECT created_at FROM ${table} WHERE ${key} = $1`, [id]],
      [`/* getOAuthAccountUnlinkedAt */ SELECT unlinked_at FROM ${table} WHERE ${key} = $1`, [id]],
      [
        `/* oauthAccountExistsByProviderUserId */ SELECT ${key} FROM ${table} WHERE ${key} = $1`,
        [id],
      ],
    ])
  })
})

describe('OAuth email domains', () => {
  it.each(providers.filter(p => p.name !== 'x'))(
    'reads the $name email domain',
    async ({ name }) => {
      const { calls, query } = captureQueries()
      await getTestOAuthAccountEmailDomainHostnameId(name, 'external-id', query)
      expect(calls).toEqual([
        [
          `/* getTestOAuthAccountEmailDomainHostnameId */ SELECT email_domain_hostname_id FROM ${name}_accounts WHERE ${name}_user_id = $1`,
          ['external-id'],
        ],
      ])
    },
  )
})

describe('OAuth provider validation', () => {
  it('rejects an unknown account and the unsupported X email lookup before querying', async () => {
    const { calls, query } = captureQueries()
    await expect(
      deleteTestOAuthAccount('unknown' as OAuthProvider, 'external-id', query),
    ).rejects.toThrow(Error)
    await expect(
      getTestOAuthAccountEmailDomainHostnameId(
        'x' as Exclude<OAuthProvider, 'x'>,
        'external-id',
        query,
      ),
    ).rejects.toThrow(Error)
    expect(calls).toEqual([])
  })
})
