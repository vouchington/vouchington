import type { TransactionQuery } from '@data-stores/psql'
import * as cleanup from '@data-stores/psql/cleanup-page'
import { captureEmptyWrites } from '@voucha/test-helpers/query-routing'
import { describe, expect, it, vi } from 'vitest'
import { deleteExpiredOAuthAuthorizationServerArtifacts } from './retention.mts'

describe('OAuth retention routing', () => {
  it('visits each artifact once per pass when no refresh families are locked', async () => {
    const record = vi.fn<(text: string, values: readonly unknown[]) => void>()
    const query = (async (text: string, values: readonly unknown[]) => {
      record(text, values)
      const rows = text.includes('lockOAuthRetentionExpiredRefreshPage')
        ? [{ id: crypto.randomUUID() }]
        : []
      return { rows, rowCount: rows.length }
    }) as unknown as TransactionQuery
    using page = vi
      .spyOn(cleanup, 'runCleanupPage')
      .mockImplementation(operation => operation(query))
    using pending = captureEmptyWrites()
    const now = new Date('2026-01-02')
    const lowerBoundDate = new Date('2026-01-01')
    await deleteExpiredOAuthAuthorizationServerArtifacts(64, { now, lowerBoundDate })
    expect(page).toHaveBeenCalledTimes(1)
    expect(pending).toHaveBeenCalledOnce()
    const artifacts = record.mock.calls.flatMap(([text, values]) => {
      const match =
        /DELETE FROM (\w+) AS target WHERE target.id IN \(\s+SELECT artifact.id FROM (\w+) AS artifact/u.exec(
          text,
        )
      return match ? [[match[1], match[2], values]] : []
    })
    const tables = ['oauth_authorization_requests', 'oauth_authorization_codes']
    // Each phase gets 16 rows, then zero deletes leave all 64 for redistribution.
    expect(artifacts).toEqual(
      [16, 64].flatMap(limit => tables.map(table => [table, table, [now, lowerBoundDate, limit]])),
    )
    const deletes = record.mock.calls.flatMap(([text]) => text.match(/DELETE FROM \w+/u)?.[0] ?? [])
    // The first pass reserves a share per phase. The second redistributes unused capacity.
    const pass = [
      ...tables.map(table => `DELETE FROM ${table}`),
      'DELETE FROM oauth_access_tokens',
      'DELETE FROM oauth_refresh_tokens',
    ]
    expect(deletes).toEqual([...pass, ...pass])
  })
})
