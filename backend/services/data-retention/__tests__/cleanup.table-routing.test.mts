import {
  expectedDirectTombstonePage,
  expectedCursoredTombstonePage,
} from '@voucha/test-helpers/operational-retention-scopes'
import type { TransactionQuery } from '@data-stores/psql'
import { resolveFriendReferencePage } from '@services/oauth-accounts/resolve-friend-reference-page'
import { captureEmptyPage } from '@voucha/test-helpers/query-routing'
import { describe, expect, it, vi } from 'vitest'
import { eraseUnlinkedFriendEdges, providers } from '../cleanup-unlinked-friend-edges.mts'
import { RETENTION } from '../cleanup-operational-tombstone-plans.mts'
import {
  deleteOperationalTombstonePage,
  deleteUnreferencedTombstonePage,
  listCandidates,
} from '../cleanup-operational-tombstone-candidates.mts'

describe('cleanup table routing', () => {
  it.each(providers)('resolves pending references for %s', async provider => {
    const { query, statements } = captureEmptyPage()
    await resolveFriendReferencePage(query, provider, crypto.randomUUID(), 1)
    expect(statements()).toEqual([
      expect.stringContaining(`UPDATE ${provider}_friends target`),
      expect.stringContaining(`FROM ${provider}_accounts account`),
    ])
  })

  it.each(providers)('erases both edge directions and completes cleanup for %s', async provider => {
    const { query, statements } = captureEmptyPage()
    await eraseUnlinkedFriendEdges(
      query,
      provider,
      { id: crypto.randomUUID(), cutoff: new Date().toISOString() },
      1,
    )
    expect(statements()).toEqual([
      expect.stringContaining(`DELETE FROM ${provider}_friends `),
      expect.stringContaining(`DELETE FROM ${provider}_friends `),
      expect.stringContaining(`FROM ${provider}_friends `),
      expect.stringContaining(`UPDATE ${provider}_accounts`),
    ])
  })

  const families = Object.keys(RETENTION) as (keyof typeof RETENTION)[]
  const cutoff = new Date('2025-03-01T00:00:00Z')
  const at = '2024-12-01 00:00:00.123456+00'
  const id = crypto.randomUUID()
  const normalize = (sql: string) => sql.replace(/\s+/gu, ' ').trim()

  const direct = (family: keyof typeof RETENTION) =>
    family === 'activitypub_post_likes' || family === 'app_attestation_keys'

  function capturePage() {
    const record = vi.fn<(sql: string, values: unknown[]) => Promise<unknown>>(async () => {
      return { rows: [], rowCount: 0 }
    })
    const query = record as unknown as TransactionQuery
    const calls = () =>
      record.mock.calls.map(([sql, values]) => [
        normalize(sql).replace(/^\/\* no-mistakes: .*?\*\/ /u, ''),
        values,
      ])
    return { query, calls }
  }

  it.each(families.filter(direct))('binds the direct tombstone delete for %s', async family => {
    const { query, calls } = capturePage()
    await deleteUnreferencedTombstonePage(query, family, cutoff, 7)
    expect(calls()).toEqual(expectedDirectTombstonePage(family, cutoff))
  })

  it.each(families.filter(family => !direct(family)))(
    'binds both scans and the guarded delete for %s',
    async family => {
      const { query, calls } = capturePage()
      const limit = family === 'remote_actors' ? 7 : 1
      await listCandidates(query, family, cutoff, limit, {
        cursor_at: null,
        cursor_record_id: null,
        sweep_cutoff_at: null,
      })
      await listCandidates(query, family, cutoff, limit, {
        cursor_at: at,
        cursor_record_id: id,
        sweep_cutoff_at: cutoff,
      })
      await deleteOperationalTombstonePage(query, family, [id], cutoff)
      expect(calls()).toEqual(expectedCursoredTombstonePage(family, cutoff, at, id))
    },
  )
})
