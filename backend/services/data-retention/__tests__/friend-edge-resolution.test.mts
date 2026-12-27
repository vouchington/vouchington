import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { rewritePostgresTransactionRowsForTest } from '@voucha/test-helpers/injected-postgres-transactions'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { providers } from '../cleanup-unlinked-friend-edges.mts'
import { cleanupOAuthFriendEdgeWork } from '../cleanup-oauth-friend-edges.mts'

describe.each(providers)('%s friend resolution', provider => {
  it.each([true, false])('locks and completes the same provider (scoped = %s)', async scoped => {
    const now = new Date('2020-01-02T00:00:00Z')
    const id = randomUUID()
    // Exercise completion without resolving any real account selected by the global lock.
    const restore = rewritePostgresTransactionRowsForTest(
      'lockFriendReferenceResolution',
      values => values[0] === now,
      () => [{ id }],
    )
    try {
      const statements = await captureScopedTestQueries(() =>
        cleanupOAuthFriendEdgeWork({ batchSize: 3, maxBatches: 1 }, now, {
          provider,
          phase: 'resolve',
          ...(scoped ? { accountId: id } : {}),
        }),
      )
      expect(
        statements.filter(({ text }) => text.includes('FriendReferenceResolution')),
      ).toMatchObject([
        {
          text: `/* lockFriendReferenceResolution */
     SELECT id
     FROM ${provider}_accounts
     WHERE user_id IS NOT NULL AND friend_references_resolve_pending_at < $1::timestamptz${scoped ? '\n       AND id = $2::uuid' : ''}
     ORDER BY friend_references_resolve_pending_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED`,
          values: scoped ? [now, id] : [now],
        },
        {
          text: `/* completeFriendReferenceResolution */ UPDATE ${provider}_accounts
       SET friend_references_resolve_pending_at = NULL WHERE id = $1::uuid`,
          values: [id],
        },
      ])
    } finally {
      restore()
    }
  })
})
