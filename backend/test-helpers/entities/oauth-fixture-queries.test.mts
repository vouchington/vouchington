import { randomBytes } from 'node:crypto'
import type { QueryExecutor } from '@data-stores/psql'
import { decryptSecret } from '@modules/token-secrets'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getTestOAuthAccountAccessToken, setTestOAuthAccountAccessToken } from './friends.mts'
import { deleteTestOAuthAuthorizationFixtures } from './oauth-authorization-fixture-cleanup.mts'

function capture() {
  const calls: [string, readonly unknown[]][] = []
  const query: QueryExecutor = async (text, values) => {
    if (typeof text !== 'string' || !Array.isArray(values)) throw new Error('Expected bound SQL')
    calls.push([text.replace(/\s+/g, ' ').trim(), values])
    return { rows: [], rowCount: 0, command: '', oid: 0, fields: [] }
  }
  return { calls, query }
}

describe('OAuth fixture queries', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['facebook', 'github', 'x', 'linkedin', 'microsoft'] as const)(
    'targets the %s access token by provider ID',
    async provider => {
      vi.stubEnv(
        'VOUCHA_STORED_SECRET_ENCRYPTION_KEYS',
        `fixture:base64url:${randomBytes(32).toString('base64url')}`,
      )
      const { calls, query } = capture()
      await setTestOAuthAccountAccessToken(provider, 'external', 'test-token', query)
      await getTestOAuthAccountAccessToken(provider, 'external', query)
      const ciphertext = calls[0]![1][0]
      if (typeof ciphertext !== 'string') throw new Error('Missing ciphertext')
      expect(decryptSecret(ciphertext, `oauth:${provider}:external:access_token`)).toBe(
        'test-token',
      )
      expect(calls).toEqual([
        [
          `/* setTestOAuthAccountAccessToken */ UPDATE ${provider}_accounts SET access_token_ciphertext = $1 WHERE ${provider}_user_id = $2`,
          [expect.any(String), 'external'],
        ],
        [
          `/* getTestOAuthAccountAccessToken */ SELECT access_token_ciphertext FROM ${provider}_accounts WHERE ${provider}_user_id = $1`,
          ['external'],
        ],
      ])
    },
  )

  it('deletes each authorization fixture account in order with its own IDs', async () => {
    const { calls, query } = capture()
    await deleteTestOAuthAuthorizationFixtures(
      {
        githubUserIds: ['gh'],
        facebookUserIds: ['fb'],
        xUserIds: ['x'],
        linkedinUserIds: ['li'],
        microsoftUserIds: ['ms'],
        googleUserIds: ['g'],
      },
      query,
    )
    expect(calls).toEqual(
      [
        ['github', 'gh'],
        ['facebook', 'fb'],
        ['x', 'x'],
        ['linkedin', 'li'],
        ['microsoft', 'ms'],
        ['google', 'g'],
      ].map(([provider, id]) => [
        `/* deleteTestOAuthAuthorizationFixtures */ DELETE FROM ${provider}_accounts WHERE ${provider}_user_id = ANY($1::text[])`,
        [[id]],
      ]),
    )
  })
})
