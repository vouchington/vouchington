import * as cleanup from '@data-stores/psql/cleanup-page'
import * as psql from '@data-stores/psql'
import { describe, expect, it, vi } from 'vitest'
import { deleteExpiredOAuthAuthorizationServerArtifacts } from './retention.mts'

describe('OAuth retention routing', () => {
  it('visits each artifact once per pass when no refresh families are locked', async () => {
    const record = vi.fn<(text: string) => void>()
    const query = (async (text: string) => {
      record(text)
      const rows = text.includes('lockOAuthRetentionExpiredRefreshPage')
        ? [{ id: crypto.randomUUID() }]
        : []
      return { rows, rowCount: rows.length }
    }) as unknown as psql.TransactionQuery
    using page = vi
      .spyOn(cleanup, 'runCleanupPage')
      .mockImplementation(operation => operation(query))
    using pending = vi
      .spyOn(psql, 'write')
      .mockResolvedValue({ rows: [], rowCount: 0, fields: [], command: 'SELECT', oid: 0 })
    await deleteExpiredOAuthAuthorizationServerArtifacts(64)
    expect(page).toHaveBeenCalledTimes(1)
    expect(pending).toHaveBeenCalledOnce()
    const deletes = record.mock.calls.flatMap(([text]) => text.match(/DELETE FROM \w+/u)?.[0] ?? [])
    // The first pass reserves a share per phase. The second redistributes unused capacity.
    const pass = [
      'DELETE FROM oauth_authorization_requests',
      'DELETE FROM oauth_authorization_codes',
      'DELETE FROM oauth_access_tokens',
      'DELETE FROM oauth_refresh_tokens',
    ]
    expect(deletes).toEqual([...pass, ...pass])
  })
})
