import { describe, expect, it } from 'vitest'
import {
  createRandomTestProviderUserId,
  insertTestOAuthAccount,
} from '@voucha/test-helpers/entities/oauth-accounts'
import {
  expectedFriendEdgeLock,
  expectedFriendEdgeErase,
  invalidateTestFriendEdges,
} from '@voucha/test-helpers/entities/friend-edge-erase'
import { rewritePostgresTransactionRowsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { providers } from '../cleanup-unlinked-friend-edges.mts'
import { cleanupOAuthFriendEdgeWork } from '../cleanup-oauth-friend-edges.mts'

const limits = { batchSize: 3, maxBatches: 1 }
const now = new Date('2020-01-02T00:00:00Z')

describe('friend edge erasure', () => {
  it.each(providers)('locks and erases only the selected %s account', async provider => {
    const { account_id: accountId } = await insertTestOAuthAccount(
      provider,
      createRandomTestProviderUserId(),
    )
    if (!accountId) throw new Error('Missing account id')
    const cutoff = await invalidateTestFriendEdges(provider, accountId)
    const statements = await captureScopedTestQueries(() =>
      cleanupOAuthFriendEdgeWork(limits, now, { provider, phase: 'erase', accountId }),
    )
    expect(statements.filter(({ text }) => text.includes('Unlinked'))).toMatchObject([
      { text: expectedFriendEdgeLock(provider, accountId), values: [now, accountId] },
      ...expectedFriendEdgeErase(provider, accountId, cutoff, limits.batchSize),
    ])
  })

  it.each(providers)('locks the next %s account without an account bind', async provider => {
    // Execute the real selector without erasing an unrelated account from the shared database.
    const restore = rewritePostgresTransactionRowsForTest(
      'lockUnlinkedFriendEdgeAccount',
      values => values.length === 1,
      () => [],
    )
    try {
      const statements = await captureScopedTestQueries(() =>
        cleanupOAuthFriendEdgeWork(limits, now, { provider, phase: 'erase' }),
      )
      expect(statements.filter(({ text }) => text.includes('Unlinked'))).toMatchObject([
        { text: expectedFriendEdgeLock(provider), values: [now] },
      ])
    } finally {
      restore()
    }
  })
})
